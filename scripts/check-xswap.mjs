// check-xswap.mjs — OFFLINE (recorded answers of the swap network, a fake network).
//
// A swap of Bitcoin, Litecoin or Dogecoin for a coin on another network
// (src/lib/xswap.ts, xswaplog.ts, xswapcfg.ts and buildSwapTx in txbuild.ts)
// is one payment to an address the swap network names, with the instruction
// in the open beside it. Whoever answers the wallet's questions could name
// their own address, another coin or another receiver, so nothing an answer
// says is signed as it stands. This suite was written from the build contract
// and the recorded answers (scripts/fixtures/thorchain-answers.json,
// 2026-12-08), not from the code: it is a second opinion, with its own sums.
//
// The quotes. The wallet asks for a swap in ONE piece. The fake network of
// section H answers that question with a quote recorded that way
// (quotesOnePiece, 2026-12-09), or with one recorded the older way, the
// number of pieces left to the network, only where the network's own answer
// said it would run the swap in one piece anyway: those figures are a
// one-piece swap's, and E8b holds every stand-in to that. The older quote
// from Bitcoin to SOL was for four pieces and stands in for nothing.
// It proves:
//   A. the address paid is worked out here, from the network's key, and is
//      the address both operators list for it (27 of 27, twice);
//   B. it is paid only when both operators NAME the same key, both list it
//      as active with that address, and neither reports either network
//      stopped: one silent, a key missing or retired, another address,
//      another key (a good one too), a halt, or an answer that is no list
//      refuses. The figures beside the key are the cautious reading of both
//      answers. The network's settings can pause payouts or flag a key, by
//      exactly the names the network uses and no look-alike;
//   C. the instruction is the wallet's own: each coin's text, 80 bytes at
//      most, a swap in one piece, a limit that is rounded down and never 0,
//      a token named so that the network can only read it as the pool meant
//      (a deeper look-alike refuses), nothing but printable ASCII, and it
//      reads back;
//   D. the transaction: the network's address first, change back to the
//      first input's own address, the instruction last, final sequences, on
//      all three coins; confirmed coins only; and a changed output, amount,
//      instruction or sequence shows in what the wallet reads back;
//   E. the limits: the smallest amount (never under the network's dust
//      limit as the wallet holds it), what a refund would cost, the quote's
//      cost, the Kailah fee being the 0.5% disclosed (within rounding), the
//      quote's age, the limit written and the least a swap can then pay
//      (held to this suite's own model of the network's order and rounding:
//      the network tests the limit BEFORE it takes Kailah's fee), the fee
//      name's record as both operators give it (whose it is, the one address
//      it pays, its payout coin or none, its lease against the higher
//      height), the miner fee rate, and the wallet's own prices (worth,
//      floor, ceiling, warning, a missing price);
//   F. progress is read by rule, never by position: every recorded answer,
//      the fee's own transfer first or last, both endings, stages left out;
//   G. the record of swaps: ciphertext at rest, gone on lock and erase,
//      every row checked on the way back in, nothing written after a lock,
//      another window's row kept, a state that never goes back, finished
//      rows left alone, unfinished rows never pruned;
//   H. the whole path over a fake network: what is signed, the record made
//      and stored before anything is sent, a refusal undone, a lost answer
//      kept and sent again as the same bytes, nothing in the send log, and
//      "could not be found" only when both swap servers and, twice, the
//      coin's own service say so, half an hour after the LAST try. H18c to
//      H18f and H19c, H19d were added when the suite first met the code
//      (2026-12-08), each seen to fail first: only the try that made the
//      record can be told "nothing was sent" and lose it, and two sends of
//      one swap at once are one.
//      H1f, H8b to H8d, H9c to H9e and H22e came with the fix round
//      (2026-12-08), each seen to fail on a broken copy first: a quote that
//      is for another coin, which refusals are the network's own, the
//      deadline in a browser that has none to give, the ceiling, the cap's
//      wording, a price service that never answers, and a status read that
//      goes past one operator's refusal. B3 to B3e, B5, B6b, B9 to B9e,
//      E4b, E4c, E10 to E10h, H1g, H1j, H1k, H1m, H4 to H4e, H5b, H8e, H10
//      to H10k, H11c, H29d, H31 to H31d, H32 to H32d, J5b, J6, J6b, J7b and
//      K6 came with the second half of that round, each seen to fail on a
//      broken copy first: both operators must name the key; when each names
//      a good one and not the same, one named block settles it or nothing
//      does; the settings; the fee name's record from both operators; the
//      least amount the wallet holds itself; the order of the questions and
//      the review's clock; a coin listed twice. H40 to H48, H50 to H57 and
//      H60 to H67 came with the last part of that round (sending again, and
//      following a swap), each seen to fail on a broken copy first: a later
//      try has ten minutes, and what it does depends on where the record
//      stands; a record another window's write took off the disk is put
//      back from the in-flight ledger's entry; one swap server alone can't
//      call a swap not found or finished with nothing paid, can't move a
//      row out of either and never writes the in-flight ledger; both
//      endings can be left, and are settled for good only by a check two
//      weeks on; each swap is asked about at its own pace, four to a round;
//      and what a swap costs the coin's own data service, counted over this
//      suite's clock (H62 to H65). H21 to H27c were rewritten with them:
//      the status check now keeps time itself and answers with the rows
//      that changed and when to come back. C3d, C3e, H8f, H9f, H13b, H19e
//      to H19g, H29e, H32e and H43c came with the second review (2026-12-09),
//      and H2, C3c, H6, H8d, H9, H9b, H9d, H11b and H49 were sharpened, each
//      seen to fail on a broken copy first: what a longer fee name costs,
//      the instruction built only for the coin's own kind of address and a
//      fee rate of 10% at most, whoever asks for it,
//      the request deadline of exactly 15 s, the source coin's pool, the
//      lines of 5% (miner fee) and 3% (warning), a price rounded and never
//      cut, prices read again after the clock is set back, the signed id
//      and not the data service's answer, another window's payment during
//      the review, a lock during the prepare, and the minute that reopens
//      a swap not found. H27d, H42c, H51d, H51e, H52d and H64c came with
//      that review too, each seen to fail on a broken copy first: a lock
//      (or an erase and another wallet) landing in the middle of a round,
//      of a Retry, or of the ledger's re-read asks the data service
//      nothing more and writes nothing; a clock set back after a first
//      "never seen" or a "couldn't tell" holds no swap back; and a
//      confirming question that can't be put leaves a swap at its pace.
//      H8g, H9g to H9i, H19h and H19i came with the third review (2026-12-09),
//      and H19e and H19g were brought to what it changed, each seen to fail
//      on a broken copy first: the live suite's reading of an answer
//      (outcome(), lifted from check-xswaplive.mjs's text) is the wallet's
//      own; a clock set back by one millisecond or 30 s reads a price
//      again, and the minute is kept to the millisecond; a price is kept
//      only while it is under a minute old by the page's monotonic clock
//      too, so a clock that ran ahead and was put right holds no old price
//      once it has caught up, and the sparkline's week of prices is read
//      by the same two clocks; a swap not found, reviewed again, is held
//      back by another window's payment as a first try is ("started
//      recently"), and stays not found; and a later try's write to the
//      in-flight ledger keeps what other windows wrote there, as does the
//      write that clears its flag once the coin's data service shows it.
//      H19j and H19k came with main's ledger stamp (merged 2026-12-11), each
//      seen to fail without the swap's wiring to it: a payment another
//      window recorded during the review refuses a first Confirm and a lost
//      row's reopen even after a further Continue has cleared its entry, and
//      one recorded while the first try's row is being stored refuses it at
//      the broadcast's own record, with the row taken back. H19l to H19o
//      came with the merge review (2026-12-11): a later try is held as a
//      first try is (a fresh review of a swap still marked sent; a swap not
//      found, whose old flagged entry is asked about first and dropped when
//      the network doesn't show it, its gated write made before the row is
//      reopened; a lock between a first try's row and its ledger record),
//      and prepare takes only the seed account's gate for its coin. The
//      review of that fix (same day) added H19m3, H19p and H19q: every later
//      try is held, by the stamp and never by the device's clock, the
//      swap's own records keep its gate in step so a Retry isn't refused by
//      them, and the reported-swap path uses the data service's one answer;
//      its final review added H19r: a Ledger account's stamped payment
//      holds no swap back; H19s to H19u came with main's record-before-send
//      (48a2d8f): an in-flight record the browser won't store refuses a
//      first try in the swap's words, its row taken back, and a later try
//      in words of its own, its row as it was; a Retry of bytes on record
//      still goes out; H19v came with main's merge rule (96a2fc5, merged
//      2026-12-15): after the browser refused a try's in-flight record,
//      another window's payment dated at or before it (a clock set back,
//      or stamps ahead of the clock) still refuses a first try and a later
//      one, even once a further Continue has cleared its entry. C3f came
//      with the fee name the owner registered (2026-12-16), and J6 and J6b
//      were brought to it, each seen to fail on a copy with the name and
//      its two addresses emptied: the wallet's own name leaves every coin a
//      destination, the fee is the registered one, and a record saying
//      what the two addresses say passes the wallet's rule while one with
//      a stranger as owner puts swaps on hold;
//   J. the modules' own rules: who may call the network, who imports what,
//      the constants, and the fee name as registered;
//   K. the screens' wiring (added once the screens existed, 2026-12-08, each
//      case seen to fail on a broken copy first): the module that calls the
//      swap network loads with the swap screen and with nothing the unlocked
//      wallet loads at once, and the swap screen brings no engine; the screen
//      is a lazy chunk in a boundary of its own; the Swap button shows only
//      with swaps switched on, in real mode, on a seed account's real
//      Bitcoin, Dogecoin or Litecoin card; the screen is handed the wallet's
//      own addresses and has no address field; it passes Kailah's fee as
//      xswapFee() puts it together; Retry sends the same prepared swap; an old review
//      is not sent; and the status watcher, run here for real, asks only
//      while the page is visible, the wallet unlocked and the mode real, and
//      asks a coin's own data service only on a network the wallet shows,
//      and after a "couldn't tell" not again for ten minutes. K4b and K8p
//      came with the second review (2026-12-09): the screen is handed the
//      networks shown and where each engine stands, and a watcher that has
//      gone tells the dashboard nothing. K6c came with main's ledger stamp
//      (2026-12-11): the screen takes the ledger's gate before its in-flight
//      check and hands it to prepare, and only a first try and a lost row's
//      reopen record under it. K10 came with the fee name (2026-12-16),
//      seen to fail on a copy with the name and its addresses emptied and
//      on one with an address planted in a recorded answer: the two
//      addresses of the name's record are written in xswapcfg.ts and in no
//      other file of the project: code, checks, documents, site, the
//      extension's files and ops/;
//   L. the words on screen: the fee sentence built from the constant, on the
//      form and the review; the review's notice word for word; every row
//      title and status line; no technical word for the note a swap carries
//      or the address it pays; that address shown short with no copy button;
//      Speed up's refusal. L7b, L8c and L14 came with the second review: the
//      history export never gives the swap network's address, every figure
//      is in the units and beside the coin it belongs to, and a network
//      still loading is never said to be hidden in Settings. L14 was
//      brought to the third review's words, and L14b and L14c came with
//      it, each seen to fail on a broken copy first: the wallet's own lines
//      for a coin with no address go by how many networks the coins are on,
//      not how many coins; a network Settings hides is said to be hidden
//      there, under the heading that shows it again (swept over every
//      source, set of networks shown and state of the engines); and a list
//      asked for before an address arrived is not kept on screen when it
//      can't be asked for again: the error shows, with Try again (the
//      screen's test, run, and its catch, read as text);
//   M. the store listing: it names the swap and the fee, and the store's
//      keyword limits still hold; until the release that ships the swap
//      (2.9.0), the notes for the listing held its text back, whether or not
//      the swap was switched on in the source; from that release, the
//      privacy disclosure in those notes no longer says the swap is
//      switched off or not yet released (M4, brought to that on 2026-12-16).
//      From that release too, the list of open risks SECURITY.md sends
//      reporters to names the swap's one left open by decision: two servers
//      that agree are no proof of where a swap is sent (M5, 2026-12-17).
// The audit of 2026-12-16 brought these to its fixes, each seen to fail on
// the code before the fix: E4c (core-1: over the cap, the refund rule's own
// figure names its cause, never the swap network's least amount); H4f and
// K6d (core-2: the screen reads the fee name's record, both servers, before
// its scan spends the coin's data service); H22f (core-4: from an hour old,
// a first server that lags can't hold a row back, as the second is asked
// too and the reading furthest along moves it), with H60b, H61, H61b, K8i
// and K8j brought to count rounds, the first operator's questions, where
// they had counted every status request; L16 (screens-1: no figure is a
// total that leaves out the coin's network fee, and the rate warning
// doesn't say "after every fee"); L11, rewritten (screens-2: the progress
// screen's last line by where the swap stands, for every state; it had
// pinned "the swap carries on" for all but a swap not found); L13b
// (screens-7: the notice that an earlier payment went through after all
// says what going on does on that screen, and "would pay a second time"
// only of a send after a send); L17 (screens-4: a quote that failed is
// asked again on the refresh's beat, with no edit); K7e and L18 (screens-3:
// the review's time is heard, by a live region of its own beside the
// countdown, the review takes the focus and Back takes it at run-out), with
// K7b, K7c, K7d and L12 brought to a countdown of two nodes, the line that
// counts each second and that region; L19 (screens-6: the form's verdict is
// heard once each time it changes kind, Continue names what keeps it off,
// and the form's rate warning is no alert spoken again at each refresh).
// Every address here is the public BIP39 test vector's, made up from it, or
// the swap network's own; the recorded swaps are strangers' with their
// addresses and ids replaced by made-up ones. The two addresses of the
// wallet's own fee record are read from xswapcfg.ts and never written here
// (K10).
//
// Run from the repo root: npx tsx scripts/check-xswap.mjs
const { readFileSync, existsSync } = await import('node:fs')
const { mnemonicToSeedSync } = await import('@scure/bip39')
const { HDKey } = await import('@scure/bip32')
const { RawTx, Address, OutScript, p2pkh, p2wpkh } = await import('@scure/btc-signer')
const { sha256 } = await import('@noble/hashes/sha2')
const { ripemd160 } = await import('@noble/hashes/legacy')
const { bech32, base58, createBase58check, hex } = await import('@scure/base')

// --- a fake browser: storage and a clock that moves only when told -----------
const store = new Map()
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => void store.set(k, String(v)),
  removeItem: (k) => void store.delete(k),
}
const T0 = Date.UTC(2026, 11, 8, 22, 30, 0)
let clock = T0
Date.now = () => clock
const MINUTE = 60_000

const missing = []
const load = async (path) => {
  try {
    return await import(path)
  } catch (e) {
    missing.push(`${path}: ${e instanceof Error ? e.message.split('\n')[0] : String(e)}`)
    return {}
  }
}
const sec = await import('../src/lib/securestore.ts')
const { CHAINS } = await import('../src/lib/networks.ts')
const { isAddressOn } = await import('../src/lib/addrcheck.ts')
const { pendingUtxo, utxoInFlightBlock, ledgerGate } = await import('../src/lib/pending.ts')
const { sentToAddresses } = await import('../src/lib/sentlog.ts')
const { UtxoBroadcastError } = await import('../src/lib/utxosend.ts')
const cfg = await load('../src/lib/xswapcfg.ts')
const xlog = await load('../src/lib/xswaplog.ts')
const tb = await load('../src/lib/txbuild.ts')
const xs = await load('../src/lib/xswap.ts')

let failures = 0
const check = (name, cond, detail = '') => {
  const ok = Boolean(cond)
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
}
const thrown = (fn) => {
  try {
    fn()
    return null
  } catch (e) {
    return e
  }
}
const rejects = async (fn) => {
  try {
    await fn()
    return null
  } catch (e) {
    return e
  }
}
const said = (e) => (e instanceof Error ? e.message : e === null ? 'nothing was refused' : String(e))
// One group that stops (a missing function, a refusal nobody expected) is one
// FAIL line; the groups after it still run.
const group = async (label, fn) => {
  try {
    await fn()
  } catch (e) {
    check(`${label} ran to its end`, false, `stopped by ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`)
  }
}
// A refusal a person reads: an Error the wallet threw on purpose, of the class
// asked for, saying what was asked for. A program's own slip (a TypeError and
// its kind) stops a swap too, but it is a crash, not a refusal, and never
// counts as one. The words are kept, and each section ends by reading them
// for the wallet's own jargon.
const words = []
const SLIPS = [TypeError, ReferenceError, RangeError, SyntaxError]
const refused = (e, { cls, re } = {}) => {
  if (!(e instanceof Error) || SLIPS.some((slip) => e instanceof slip)) return false
  words.push(e.message)
  return (cls === undefined || e instanceof cls) && (re === undefined || re.test(e.message))
}
const JARGON = /\b(?:memos?|vaults?|affiliates?|utxos?|rbf|slippage)\b/i
const plainWords = (label) => {
  const bad = words.filter((w) => JARGON.test(w))
  check(`${label} every refusal in this section is in plain words (no "memo", "vault", "affiliate", "UTXO", "RBF" or "slippage"), ${words.length} read`, bad.length === 0 && words.length > 0, bad.slice(0, 3).join(' | '))
  words.length = 0
}
const pause = (ms) => new Promise((r) => setTimeout(r, ms))
// Waits for the encrypted write to land (up to 5 s on a busy machine).
const settle = async (key = 'kailah.sec.xswaps') => {
  for (let i = 0; i < 500 && !store.has(key); i++) await pause(10)
  await pause(40)
}
const copy = (v) => JSON.parse(JSON.stringify(v))
const big = (v) => (typeof v === 'bigint' ? `${v}n` : JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? `${x}n` : x)))

const F = JSON.parse(readFileSync('scripts/fixtures/thorchain-answers.json', 'utf8'))
const BTC = CHAINS.btc
const LTC = CHAINS.ltc
const DOGE = CHAINS.doge
const CHAIN_OF = { btc: BTC, ltc: LTC, doge: DOGE }
const NET_CHAIN = { btc: 'BTC', ltc: 'LTC', doge: 'DOGE' }
// Kailah's fee as a test passes it: the name recorded from the network, and
// what its record in the fixture says (owner and the one address it pays,
// both made up there), with no payout coin.
const FEE = { name: 't', bps: 50, owner: F.feeName.owner, pays: F.feeName.aliases.find((a) => a.chain === 'THOR').address, asset: '', assetPays: '' }
const CANT = /Can['\u2019]t confirm where to send this swap right now\. Nothing was sent\./

// --- the test wallet, and addresses made up from it --------------------------
const MN = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'
const OTHER_MN = 'legal winner thank year wave sausage worth useful legal winner thank yellow'
const root = HDKey.fromMasterSeed(mnemonicToSeedSync(MN))
const VEC = {
  btc: 'bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu',
  ltc: 'ltc1qjmxnz78nmc8nq77wuxh25n2es7rzm5c2rkk4wh',
  doge: 'DBus3bamQjgJULBJtYXpEzDWQRwF5iwxgC',
  evm: '0x9858EfFD232B4033E47d90003D41EC34EcaEda94',
  tron: 'TUEZSdKsoDHQMeZwihtdoBiN46zxhGWYdH',
}
const payTo = (chain, publicKey) => (chain.addressType === 'p2wpkh' ? p2wpkh(publicKey, chain.network) : p2pkh(publicKey, chain.network))
function deriveAt(chain, branch, index) {
  const path = `${chain.accountPath}/${branch}/${index}`
  const node = root.derive(path)
  return { chain: chain.id, address: payTo(chain, node.publicKey).address, path, publicKey: node.publicKey, privateKey: node.privateKey, branch, index }
}
const bytes = (label, n = 32) => {
  let out = new Uint8Array(0)
  for (let i = 0; out.length < n; i++) out = Uint8Array.from([...out, ...sha256(new TextEncoder().encode(`xswap check ${label}#${i}`))])
  return out.slice(0, n)
}
const b58check = createBase58check(sha256)
const txidOf = (label) => hex.encode(bytes(`txid ${label}`))
// someone else's address on a coin's network: a key of the test wallet no account uses
const stranger = (chain, n) => payTo(chain, root.derive(`m/7'/${n}'`).publicKey).address
const SOL_ADDR = base58.encode(bytes('a solana address'))
const DEST = { btc: VEC.btc, ltc: VEC.ltc, doge: VEC.doge, eth: VEC.evm, 'eth-usdc': VEC.evm, 'base-eth': VEC.evm, 'base-usdc': VEC.evm, bnb: VEC.evm, sol: SOL_ADDR, trx: VEC.tron, 'tron-usdt': VEC.tron }
const scriptOf = (chain, address) => OutScript.encode(Address(chain.network).decode(address))
const addressOf = (chain, script) => {
  try {
    return Address(chain.network).encode(OutScript.decode(script))
  } catch {
    return null
  }
}
// A funding transaction paying `value` to `script` (Dogecoin signs against the whole of it).
function fund(value, script, seed) {
  const raw = RawTx.encode({
    version: 1,
    segwitFlag: undefined,
    inputs: [{ txid: new Uint8Array(32).fill(seed), index: 0, finalScriptSig: Uint8Array.from([0x51]), sequence: 0xffffffff }],
    outputs: [{ amount: value, script }],
    witnesses: undefined,
    lockTime: 0,
  })
  return { txid: hex.encode(sha256(sha256(raw)).reverse()), hex: hex.encode(raw) }
}
// Coins of the test wallet: values[i] sits on receive address i + 1, so the
// largest coin (the first input) is never the wallet's first address.
function walletOf(chain, values, seed = 0xa0) {
  const keys = values.map((_, i) => deriveAt(chain, 0, i + 1))
  const byAddress = Object.fromEntries(keys.map((k) => [k.address, k]))
  const utxos = values.map((value, i) => {
    const key = keys[i]
    if (chain.addressType === 'p2pkh') {
      const f = fund(value, scriptOf(chain, key.address), seed + i)
      return { txid: f.txid, vout: 0, value, rawTxHex: f.hex, address: key.address, branch: 0, index: i + 1, confirmed: true }
    }
    return { txid: txidOf(`${chain.id} coin ${seed + i}`), vout: i, value, address: key.address, branch: 0, index: i + 1, confirmed: true }
  })
  return { keys, utxos, keyFor: (u) => byAddress[u.address] }
}
// What a signed transaction is, read here from its bytes.
function read(chain, txHex) {
  const full = hex.decode(txHex)
  const raw = RawTx.decode(full)
  const bare = RawTx.encode({ ...raw, segwitFlag: undefined, witnesses: undefined })
  return {
    raw,
    txid: hex.encode(sha256(sha256(bare)).reverse()),
    vsize: Math.ceil((bare.length * 3 + full.length) / 4),
    outs: raw.outputs.map((o) => ({ value: o.amount, script: hex.encode(o.script), address: addressOf(chain, o.script) })),
  }
}
const change = (txHex, edit) => {
  const raw = RawTx.decode(hex.decode(txHex))
  edit(raw)
  return hex.encode(RawTx.encode(raw))
}
const opReturn = (text) => {
  const d = new TextEncoder().encode(text)
  return hex.encode(Uint8Array.from(d.length <= 75 ? [0x6a, d.length, ...d] : [0x6a, 0x4c, d.length, ...d]))
}

// --- this suite's own sums ------------------------------------------------------
const AMINO = [0xeb, 0x5a, 0xe9, 0x87, 0x21]
const hash160 = (b) => ripemd160(sha256(b))
function myVaultAddress(from, pubKey) {
  const d = bech32.decode(pubKey, 200)
  const body = bech32.fromWords(d.words)
  if (d.prefix !== 'thorpub' || body.length !== 38 || AMINO.some((x, i) => body[i] !== x)) throw new Error('not a key')
  const h = hash160(body.slice(5))
  if (from === 'doge') return b58check.encode(Uint8Array.from([0x1e, ...h]))
  return bech32.encode(from === 'btc' ? 'bc' : 'ltc', [0, ...bech32.toWords(h)])
}
const thorpub = (prefix, body) => bech32.encode(prefix, bech32.toWords(Uint8Array.from(body)), 200)
// The network's way of reading an asset: the exact pool if there is one, else
// chain + ticker + the END of what follows "-", the deepest pool winning.
const MY_POOLS = F.pools.map((p) => ({ asset: p.asset, rune: BigInt(p.balance_rune) }))
function myResolve(text, pools) {
  const t = text.toUpperCase()
  if (pools.some((p) => p.asset === t)) return t
  const m = /^([^.]+)\.([^-]+)-(.+)$/.exec(t)
  if (m === null) return null
  const hits = pools.filter((p) => {
    const q = /^([^.]+)\.([^-]+)-(.+)$/.exec(p.asset)
    return q !== null && q[1] === m[1] && q[2] === m[2] && q[3].endsWith(m[3])
  })
  return hits.length === 0 ? null : hits.reduce((a, b) => (b.rune > a.rune ? b : a)).asset
}
const limitOf = (text) => {
  const m = /^([1-9]\d*)(?:e(\d+))?$/.exec(text)
  return m === null ? null : BigInt(m[1]) * 10n ** BigInt(m[2] ?? '0')
}
const printable = (s) => /^[\x20-\x7e]+$/.test(s)
// The network's order for a swap in one piece, as this suite models it (read
// from the network's source, 2026-12-08). The swap goes through only if what
// it made (E), less the fee for paying out (O), reaches the limit written.
// Kailah's fee is then b/10,000 of E, rounded half up, and what is paid is E
// less both fees, cut DOWN to the step the coin is paid in. null: the limit
// was not reached, and the network returns the coins.
const halfUp = (a, b, c) => (a * b + c / 2n) / c
const networkPays = (E, O, limit, b, step) => {
  if (E - O < limit) return null
  const net = E - halfUp(b, E, 10000n) - O
  return net - (net % step)
}
// This suite's own sums of the two figures the wallet takes from a quote: the
// limit that keeps the least payout at 1% under the quote, with room for
// twice the quoted payout fee, and that least payout.
const myLimit = (expected, outbound, b = 50n) => {
  const top = 10000n * ((expected * 9900n) / 10000n) + b * 2n * outbound
  return top % (10000n - b) === 0n ? top / (10000n - b) : top / (10000n - b) + 1n
}
const myLeast = (written, outbound, step = 1n, b = 50n) => {
  const v = (written * (10000n - b) - b * 2n * outbound) / 10000n
  return v - (v % step)
}
// the same numbers on every run, for the cases tried in bulk
const dice = (seed) => {
  let x = BigInt(seed)
  return (below) => {
    x = (x * 6364136223846793005n + 1442695040888963407n) & ((1n << 64n) - 1n)
    return (x >> 11n) % below
  }
}
const SHORT = { btc: 'b', ltc: 'l', doge: 'd', eth: 'e', 'base-eth': 'f', bnb: 's', sol: 'o', trx: 'tr' }
const asset = (id) => cfg.xswapAsset(id)
const priceTable = (byId) => Object.fromEntries(Object.entries(byId).map(([id, p]) => [asset(id).priceSymbol, p]))
// prices that agree with the recorded quotes to within a percent or two
const PRICES = { btc: 47500, doge: 0.0487, ltc: 35.3, 'tron-usdt': 1, 'eth-usdc': 1, sol: 60.3, eth: 1500, bnb: 300, trx: 0.12 }
const micro = (units, price) => (units * BigInt(Math.round(price * 1e6))) / 100_000_000n

if (missing.length > 0) check('0 every module this suite checks loads', false, missing.join(' | '))

console.log('--- A. the address paid is worked out here, from the network\'s key ---')
await group('A', async () => {
  let n = 0
  const wrong = []
  for (const [operator, list] of Object.entries(F.vaults)) {
    for (const v of list) {
      for (const from of ['btc', 'ltc', 'doge']) {
        const shown = v.addresses.find((a) => a.chain === NET_CHAIN[from])?.address
        const got = thrown(() => xs.vaultAddress(from, v.pub_key))
        const theirs = got === null ? xs.vaultAddress(from, v.pub_key) : `refused: ${said(got)}`
        n++
        if (theirs !== shown || myVaultAddress(from, v.pub_key) !== shown) wrong.push(`${operator} ${v.pub_key.slice(-6)} ${from}: ${theirs}`)
      }
    }
  }
  check(`A1 all ${n} Bitcoin, Litecoin and Dogecoin addresses in the two operators' lists (27 each) come out of the keys beside them, by the wallet's sum and by this suite's own`, n === 54 && wrong.length === 0, wrong.slice(0, 3).join(' | '))
  const key = F.inbound.liquify.find((e) => e.chain === 'BTC').pub_key
  const a = { btc: xs.vaultAddress('btc', key), ltc: xs.vaultAddress('ltc', key), doge: xs.vaultAddress('doge', key) }
  check('A2 one key gives a native segwit address on Bitcoin and on Litecoin and a legacy address on Dogecoin, each valid on its own network and on no other',
    /^bc1q[02-9ac-hj-np-z]{38}$/.test(a.btc) && /^ltc1q[02-9ac-hj-np-z]{38}$/.test(a.ltc) && /^D[1-9A-HJ-NP-Za-km-z]{33}$/.test(a.doge) &&
      isAddressOn('utxo', 'btc', a.btc) && isAddressOn('utxo', 'ltc', a.ltc) && isAddressOn('utxo', 'doge', a.doge) && !isAddressOn('utxo', 'ltc', a.btc) && !isAddressOn('utxo', 'btc', a.ltc), big(a))
  const body = [...bech32.fromWords(bech32.decode(key, 200).words)]
  const bad = {
    'a key with one character changed (its checksum fails)': `${key.slice(0, -1)}${key.endsWith('q') ? 'p' : 'q'}`,
    'the same bytes under another prefix': thorpub('cosmospub', body),
    'a key of another kind (not the secp256k1 marker)': thorpub('thorpub', [0x16, 0x24, 0xde, 0x64, 0x20, ...body.slice(5)]),
    'a key one byte short': thorpub('thorpub', body.slice(0, -1)),
    'a key one byte long': thorpub('thorpub', [...body, 7]),
    'a key that is not in its short form': thorpub('thorpub', [...AMINO, 0x04, ...body.slice(6)]),
    'an address where a key belongs': a.btc,
    'nothing': '',
  }
  const taken = Object.entries(bad).filter(([, k]) => !(thrown(() => xs.vaultAddress('btc', k)) instanceof Error)).map(([label]) => label)
  check(`A3 ${Object.keys(bad).length} things that are not the network's key give no address at all`, taken.length === 0, taken.join(', '))
})

console.log('--- B. it is paid only when both operators agree on it ---')
const NAMED = F.inbound.liquify.find((e) => e.chain === 'BTC').pub_key
const EARLIER = F.inbound.liquifyEarlier.find((e) => e.chain === 'BTC').pub_key
const lists = () => [copy(F.vaults.liquify), copy(F.vaults.keplr)]
const named = () => [copy(F.inbound.liquify), copy(F.inbound.keplr)]
const vaultIn = (list, key) => list.find((v) => v.pub_key === key)
const entry = (list, chain) => list.find((e) => e.chain === chain)
await group('B', async () => {
  const picks = { btc: xs.pickVault('btc', asset('ltc'), lists(), named()), ltc: xs.pickVault('ltc', asset('btc'), lists(), named()), doge: xs.pickVault('doge', asset('btc'), lists(), named()) }
  const want = { btc: [4n, 1490n, 1000n], ltc: [36n, 710574n, 100000n], doge: [750000n, 513871036n, 100000000n] }
  check('B1 with both operators answering alike, the address is this suite\'s own sum from the key they both name, with that network\'s fee rate, refund cost and smallest amount',
    ['btc', 'ltc', 'doge'].every((f) => picks[f].pubKey === NAMED && picks[f].address === myVaultAddress(f, NAMED) && picks[f].address === entry(F.inbound.liquify, NET_CHAIN[f]).address &&
      picks[f].gasRate === want[f][0] && picks[f].outboundFee === want[f][1] && picks[f].dust === want[f][2]), big(picks))
  check('B1b ...and Bitcoin, Dogecoin and Litecoin are open for swaps while adding to pools is paused on them (the recorded state): that pause is not a halt',
    ['BTC', 'DOGE', 'LTC'].every((c) => entry(F.inbound.liquify, c).chain_lp_actions_paused === true && entry(F.inbound.liquify, c).halted === false))
  check('B2 the two operators recorded at one moment name the same key, and it is active in both lists; a second key was named minutes earlier and is active too',
    entry(F.inbound.keplr, 'BTC').pub_key === NAMED && EARLIER !== NAMED && [F.vaults.liquify, F.vaults.keplr].every((l) => vaultIn(l, NAMED).status === 'ActiveVault' && vaultIn(l, EARLIER).status === 'ActiveVault'))
  // Both must NAME the key. A key that is merely active in both lists is not enough: the
  // list of keys goes on calling a key active after the network has flagged it.
  const differ = thrown(() => xs.pickVault('btc', asset('ltc'), lists(), [copy(F.inbound.liquify), copy(F.inbound.liquifyEarlier)]))
  const differBack = thrown(() => xs.pickVault('btc', asset('ltc'), lists(), [copy(F.inbound.liquifyEarlier), copy(F.inbound.liquify)]))
  check('B3 the first operator names one active key and the second another, each good in every other way (active in both lists, the right address beside it): refused, and neither key is paid',
    refused(differ, { cls: xs.XSwapUnavailable, re: CANT }) && vaultIn(F.vaults.keplr, EARLIER).status === 'ActiveVault' && entry(F.inbound.liquifyEarlier, 'BTC').address === myVaultAddress('btc', EARLIER), said(differ))
  check('B3b ...and the same with the answers the other way round: no operator\'s word counts for more than the other\'s', refused(differBack, { cls: xs.XSwapUnavailable, re: CANT }), said(differBack))
  const bothEarlier = xs.pickVault('btc', asset('ltc'), lists(), [copy(F.inbound.liquifyEarlier), copy(F.inbound.liquifyEarlier)])
  check('B3c when both name the other key, that one is paid, with the figures recorded beside it', bothEarlier.pubKey === EARLIER && bothEarlier.address === myVaultAddress('btc', EARLIER) && bothEarlier.gasRate === 3n && bothEarlier.outboundFee === 989n && bothEarlier.dust === 1000n, big(bothEarlier))
  // The figures: the cautious reading of every operator's row.
  const figures = (first, second) => {
    const i = named()
    Object.assign(entry(i[0], 'BTC'), first)
    Object.assign(entry(i[1], 'BTC'), second)
    return thrown(() => xs.pickVault('btc', asset('ltc'), lists(), i)) ?? xs.pickVault('btc', asset('ltc'), lists(), i)
  }
  const lowSecond = figures({}, { gas_rate: '3', outbound_fee: '989', dust_threshold: '0' })
  const lowFirst = figures({ gas_rate: '3', outbound_fee: '989', dust_threshold: '0' }, {})
  const highSecond = figures({}, { gas_rate: '1000000', outbound_fee: '99999999', dust_threshold: '5000' })
  const highFirst = figures({ gas_rate: '1000000', outbound_fee: '99999999', dust_threshold: '5000' }, {})
  const zeroRate = figures({ gas_rate: '0' }, {})
  const is = (p, g, o, d) => !(p instanceof Error) && p.gasRate === g && p.outboundFee === o && p.dust === d
  check('B3d the figures are read from BOTH operators\' rows, whichever comes first: the largest refund cost and the largest smallest-amount (an operator that says 0 can\'t lower either) and the smallest fee rate (one that says a million can\'t raise it)',
    is(lowSecond, 3n, 1490n, 1000n) && is(lowFirst, 3n, 1490n, 1000n) && is(highSecond, 4n, 99999999n, 5000n) && is(highFirst, 4n, 99999999n, 5000n) && is(zeroRate, 0n, 1490n, 1000n), big([lowSecond, lowFirst, highSecond, highFirst, zeroRate]))
  const unread = []
  for (const server of [0, 1]) for (const field of ['gas_rate', 'outbound_fee', 'dust_threshold']) for (const [label, value] of [['missing', undefined], ['a number, not text', 1490], ['"1e3"', '1e3'], ['negative', '-1']]) {
    const i = named()
    entry(i[server], 'BTC')[field] = value
    const e = thrown(() => xs.pickVault('btc', asset('ltc'), lists(), i))
    if (!refused(e, { cls: xs.XSwapUnavailable, re: CANT })) unread.push(`${field} ${label} from operator ${server + 1}: ${said(e)}`)
  }
  check('B3e ...and a figure that can\'t be read in either operator\'s row (24 cases: missing, a number where text belongs, "1e3", negative) refuses the swap; it is never taken as 0', unread.length === 0, unread.slice(0, 3).join(' | '))
  // the address a server writes beside the key is never what is paid
  const liar = named()
  entry(liar[0], 'BTC').address = stranger(BTC, 1)
  const lied = thrown(() => xs.pickVault('btc', asset('ltc'), lists(), liar))
  check('B4 an operator that writes another address beside the key is refused, or ignored: the address it wrote is never the one paid',
    lied instanceof Error ? refused(lied) : xs.pickVault('btc', asset('ltc'), lists(), liar).address === myVaultAddress('btc', NAMED), said(lied))
  const everywhere = [named(), lists()]
  const fake = stranger(BTC, 4)
  for (const i of [0, 1]) {
    entry(everywhere[0][i], 'BTC').address = fake
    entry(vaultIn(everywhere[1][i], NAMED).addresses, 'BTC').address = fake
  }
  const agreedLie = thrown(() => xs.pickVault('btc', asset('ltc'), everywhere[1], everywhere[0]))
  check('B4b ...not even when both operators write that address beside the key in every answer: what the wallet works out from the key decides, and it refuses', refused(agreedLie, { cls: xs.XSwapUnavailable, re: CANT }), said(agreedLie))

  const nobodys = thorpub('thorpub', [...AMINO, 2, ...bytes('a key nobody lists', 32)])
  const cases = {
    'the second operator gave no list of keys': () => { const v = lists(); v[1] = null; return [v, named()] },
    'the first operator gave no list of keys': () => { const v = lists(); v[0] = null; return [v, named()] },
    'the second operator named no addresses': () => { const i = named(); i[1] = null; return [lists(), i] },
    'the first operator named no addresses': () => { const i = named(); i[0] = null; return [lists(), i] },
    'only one operator was asked': () => [[lists()[0]], [named()[0]]],
    'the key is missing from the second list': () => { const v = lists(); v[1] = v[1].filter((x) => x.pub_key !== NAMED); return [v, named()] },
    'the key is missing from the first list': () => { const v = lists(); v[0] = v[0].filter((x) => x.pub_key !== NAMED); return [v, named()] },
    'the key is in the second list twice': () => { const v = lists(); v[1].push(copy(vaultIn(v[1], NAMED))); return [v, named()] },
    'the key is retired in the second list': () => { const v = lists(); vaultIn(v[1], NAMED).status = 'InactiveVault'; return [v, named()] },
    'the key is being retired in the first list': () => { const v = lists(); vaultIn(v[0], NAMED).status = 'RetiringVault'; return [v, named()] },
    'the second list shows another Bitcoin address for the key': () => { const v = lists(); entry(vaultIn(v[1], NAMED).addresses, 'BTC').address = stranger(BTC, 2); return [v, named()] },
    'the first list shows another Bitcoin address for the key': () => { const v = lists(); entry(vaultIn(v[0], NAMED).addresses, 'BTC').address = stranger(BTC, 3); return [v, named()] },
    'the second list shows the key\'s Litecoin address as its Bitcoin one': () => { const v = lists(); entry(vaultIn(v[1], NAMED).addresses, 'BTC').address = myVaultAddress('ltc', NAMED); return [v, named()] },
    'the second list has no Bitcoin address for the key': () => { const v = lists(); const k = vaultIn(v[1], NAMED); k.addresses = k.addresses.filter((a) => a.chain !== 'BTC'); return [v, named()] },
    'the second list of keys is an error, not a list': () => { const v = lists(); v[1] = { code: 13, message: 'internal', details: [] }; return [v, named()] },
    'the first list of keys is a line of text': () => { const v = lists(); v[0] = 'upstream connect error'; return [v, named()] },
    'the second operator\'s addresses are not a list': () => { const i = named(); i[1] = {}; return [lists(), i] },
    'the first operator names no key for Bitcoin': () => { const i = named(); i[0] = i[0].filter((e) => e.chain !== 'BTC'); return [lists(), i] },
    'the second operator names no key for Bitcoin': () => { const i = named(); i[1] = i[1].filter((e) => e.chain !== 'BTC'); return [lists(), i] },
    'the second operator has two rows for Bitcoin': () => { const i = named(); i[1].push(copy(entry(i[1], 'BTC'))); return [lists(), i] },
    'the first operator names something that is no key': () => { const i = named(); entry(i[0], 'BTC').pub_key = 'thorpub1notakey'; return [lists(), i] },
    'the second operator names something that is no key': () => { const i = named(); entry(i[1], 'BTC').pub_key = 'thorpub1notakey'; return [lists(), i] },
    'the first operator names a key neither list holds': () => { const i = named(); Object.assign(entry(i[0], 'BTC'), { pub_key: nobodys, address: myVaultAddress('btc', nobodys) }); return [lists(), i] },
    'the second operator names a key neither list holds': () => { const i = named(); Object.assign(entry(i[1], 'BTC'), { pub_key: nobodys, address: myVaultAddress('btc', nobodys) }); return [lists(), i] },
    'the second operator writes another address beside the key': () => { const i = named(); entry(i[1], 'BTC').address = stranger(BTC, 5); return [lists(), i] },
    'the second operator writes the other key\'s address beside the key': () => { const i = named(); entry(i[1], 'BTC').address = myVaultAddress('btc', EARLIER); return [lists(), i] },
    'the second operator names a key the first operator\'s list calls retired': () => { const v = lists(); vaultIn(v[0], EARLIER).status = 'RetiringVault'; return [v, [copy(F.inbound.liquify), copy(F.inbound.liquifyEarlier)]] },
    'both operators name a key the second operator\'s list calls retired': () => { const v = lists(); vaultIn(v[1], EARLIER).status = 'InactiveVault'; return [v, [copy(F.inbound.liquifyEarlier), copy(F.inbound.liquifyEarlier)]] },
  }
  const let_through = []
  const other_words = []
  for (const [label, make] of Object.entries(cases)) {
    const [v, i] = make()
    const e = thrown(() => xs.pickVault('btc', asset('ltc'), v, i))
    if (!(e instanceof Error)) let_through.push(label)
    else if (!refused(e, { cls: xs.XSwapUnavailable, re: CANT })) other_words.push(`${label}: ${e.constructor.name} "${e.message}"`)
  }
  check(`B5 ${Object.keys(cases).length} ways the two operators can fail to agree all refuse: one silent, a key missing, listed twice, retired or with another address, a key only one of them names, an answer that is no list`, let_through.length === 0, let_through.join(', '))
  check('B5b ...each as "try later" (XSwapUnavailable), in the words "Can\'t confirm where to send this swap right now. Nothing was sent."', let_through.length === 0 && other_words.length === 0, other_words.slice(0, 3).join(' | '))

  const flags = ['halted', 'global_trading_paused', 'chain_trading_paused']
  const open = []
  const unsaid = []
  for (const server of [0, 1]) for (const chain of ['BTC', 'LTC']) for (const flag of flags) {
    const i = named()
    entry(i[server], chain)[flag] = true
    const e = thrown(() => xs.pickVault('btc', asset('ltc'), lists(), i))
    if (!refused(e, { cls: xs.XSwapUnavailable, re: chain === 'BTC' ? /paused Bitcoin for now/ : /paused Litecoin for now/ })) open.push(`${flag} on ${chain} from operator ${server + 1}`)
    const j = named()
    delete entry(j[server], chain)[flag]
    if (!refused(thrown(() => xs.pickVault('btc', asset('ltc'), lists(), j)), { cls: xs.XSwapUnavailable, re: CANT })) unsaid.push(`${flag} on ${chain} from operator ${server + 1}`)
  }
  check('B6 a halt, a pause of all trading or a pause of that network\'s trading, reported by either operator for the coin sent or the coin wanted, refuses, saying which coin is paused (12 cases); and an operator that doesn\'t say whether a network is stopped is not taken to mean it is running (12 more)', open.length === 0 && unsaid.length === 0, [...open, ...unsaid].join(', '))
  const haltedAndApart = []
  for (const server of [0, 1]) {
    const i = [copy(F.inbound.liquify), copy(F.inbound.liquifyEarlier)]
    entry(i[server], 'LTC').halted = true
    const e = thrown(() => xs.pickVault('btc', asset('ltc'), lists(), i))
    if (!refused(e, { cls: xs.XSwapUnavailable, re: /paused Litecoin for now/ })) haltedAndApart.push(`operator ${server + 1}: ${said(e)}`)
  }
  check('B6b a stop is judged before anything else: with the two operators naming different keys AND one of them reporting a halt, the refusal is the halt\'s', haltedAndApart.length === 0, haltedAndApart.join(' | '))
  const stoppedNow = ['eth', 'eth-usdc', 'base-eth', 'base-usdc'].filter((id) => !refused(thrown(() => xs.pickVault('btc', asset(id), lists(), named()))))
  const openNow = ['ltc', 'doge', 'bnb', 'sol', 'trx', 'tron-usdt'].filter((id) => thrown(() => xs.pickVault('btc', asset(id), lists(), named())) !== null)
  check('B7 as recorded: Ethereum and Base were halted, so all four of their coins refuse, and the other six destinations pass', stoppedNow.length === 0 && openNow.length === 0, `not refused: ${stoppedNow.join() || 'none'}; refused: ${openNow.join() || 'none'}`)

  // The network's settings: a pause of payouts, and a flag against a key.
  const M = () => [copy(F.mimir.liquify), copy(F.mimir.keplr)]
  const CHAINS_PAID = [...new Set(cfg.XSWAP_ASSETS.map((a) => a.chain))]
  const pausedNow = CHAINS_PAID.filter((c) => xs.payoutsPaused(M(), c))
  check('B9 the settings as recorded (each operator\'s own list): payouts were paused on Ethereum and on no other network the wallet swaps with; every name the check reads is in both lists as a whole number, and the lists hold a value too large for a JavaScript number, which bothers nothing',
    pausedNow.join() === 'ETH' && CHAINS_PAID.length === 8 && [F.mimir.liquify, F.mimir.keplr].every((m) => m.HALTSIGNING === 0 && m.HALTSIGNINGETH === 1 && CHAINS_PAID.every((c) => Number.isInteger(m[`HALTSIGNING${c}`])) && !Number.isSafeInteger(m.MAXRUNESUPPLY)) &&
      /"MAXRUNESUPPLY":35964828596420817[,}]/.test(readFileSync('scripts/fixtures/thorchain-answers.json', 'utf8')), `paused: ${pausedNow.join()}`)
  const notPaused = []
  const stillOpen = []
  for (const server of [0, 1]) for (const name of ['HALTSIGNING', 'HALTSIGNINGBTC', 'HALTOUTBOUND', 'HALTOUTBOUNDBTC']) for (const value of [1, 28956940, '1']) {
    const m = M()
    m[server][name] = value
    if (xs.payoutsPaused(m, 'BTC') !== true) notPaused.push(`${name} = ${JSON.stringify(value)} from operator ${server + 1}`)
    // a pause of one network is no pause of another; a pause of everything is
    if (xs.payoutsPaused(m, 'LTC') !== (name === 'HALTSIGNING' || name === 'HALTOUTBOUND')) stillOpen.push(`${name} read for Litecoin`)
  }
  check('B9b payouts are paused on a network when either operator\'s list sets, above 0, the pause of all signing, of that network\'s signing, or the same two for "outbound" (which the network\'s next version adds): 24 cases, a block height or text of digits included; and a pause of one network is not a pause of another',
    notPaused.length === 0 && stillOpen.length === 0, [...notPaused, ...stillOpen].slice(0, 3).join(' | '))
  const lookAlikes = M()
  for (const m of lookAlikes) Object.assign(m, { HALTETHSIGNING: 1, HALTTRRONTRADING: 1, HALTBTCHAIN: 1, HALTBTCTRADING: 1, HALTTRADING: 1, HALTCHAINGLOBAL: 1, NODEPAUSECHAINGLOBAL: 28476550, HALTCHURNING: 1, SOLVENCYHALTBTCCHAIN: 1, HALTSIGNINGBT: 1, XHALTSIGNINGBTC: 1, haltsigningbtc: 1, HALTSIGNINGETH: 0 })
  const fooled = ['BTC', 'ETH', 'TRON'].filter((c) => xs.payoutsPaused(lookAlikes, c))
  check('B9c only those four names are read. The three one letter off them in the live list (HALTETHSIGNING, HALTTRRONTRADING, HALTBTCHAIN) pause nothing, nor do the trading and chain halts (the address list carries those), a name with a letter more or less, or one in small letters',
    fooled.length === 0 && 'HALTETHSIGNING' in F.mimir.liquify && 'HALTTRRONTRADING' in F.mimir.liquify && 'HALTBTCHAIN' in F.mimir.liquify, fooled.join())
  const unset = M()
  for (const m of unset) { m.HALTSIGNINGBTC = -1; delete m.HALTSIGNING }
  const oddValue = M()
  oddValue[1].HALTSIGNINGBTC = 'yes'
  const oneList = xs.payoutsPaused([copy(F.mimir.liquify), null], 'ETH') === true && xs.payoutsPaused([null, copy(F.mimir.keplr)], 'BTC') === false && xs.payoutsPaused(['<html>', copy(F.mimir.keplr)], 'BTC') === false
  const noList = [[null, null], [], ['page', 7], [[], null], undefined].map((m) => thrown(() => xs.payoutsPaused(m, 'BTC')))
  check('B9d a name that is absent, or set to -1 (the network\'s "unset"), is no pause; a value under one of the four names that is no number is read as a pause, the cautious way; one operator\'s list is enough to go on; and with no list from anyone there is no verdict: "couldn\'t reach"',
    xs.payoutsPaused(unset, 'BTC') === false && xs.payoutsPaused(oddValue, 'BTC') === true && oneList && noList.every((e) => refused(e, { cls: xs.XSwapUnavailable, re: /Couldn['\u2019]t reach the swap network/ })), noList.map(said).join(' | '))
  const flagged = (edit) => { const m = M(); edit(m); return xs.vaultFlagged(m, NAMED) }
  const KEY_CAPS = NAMED.toUpperCase()
  const recordedFlag = Object.keys(F.mimir.liquify).find((k) => k.startsWith('COMPROMISEDVAULT-'))
  check('B9e a key is flagged when either operator\'s list marks it compromised, or halted for insolvency on any network, by the network\'s own names (the key in capitals); a flag against another key, a flag set to 0, and the flag the recorded lists really hold (against a key no operator names) leave it alone',
    flagged(() => undefined) === false && recordedFlag !== undefined && F.mimir.liquify[recordedFlag] === 1 && !recordedFlag.endsWith(KEY_CAPS) &&
      flagged((m) => { m[0][`COMPROMISEDVAULT-${KEY_CAPS}`] = 1 }) === true && flagged((m) => { m[1][`COMPROMISEDVAULT-${KEY_CAPS}`] = 29000000 }) === true &&
      flagged((m) => { m[1][`SOLVENCYHALTVAULT-${KEY_CAPS}-BTC`] = 1 }) === true && flagged((m) => { m[0][`SOLVENCYHALTVAULT-${KEY_CAPS}-AVAX`] = 28000000 }) === true &&
      flagged((m) => { m[0][`COMPROMISEDVAULT-${KEY_CAPS}`] = 0; m[1][`SOLVENCYHALTVAULT-${KEY_CAPS}-BTC`] = 0 }) === false &&
      flagged((m) => { m[0][`COMPROMISEDVAULT-${EARLIER.toUpperCase()}`] = 1; m[1][`SOLVENCYHALTVAULT-${EARLIER.toUpperCase()}-BTC`] = 1 }) === false &&
      flagged((m) => { m[0][`COMPROMISEDVAULT-${NAMED}`] = 1 }) === false && flagged((m) => { m[0][`SOLVENCYHALTVAULT-${KEY_CAPS}X-BTC`] = 1; m[0][`SOLVENCYHALTVAULT-${KEY_CAPS}`] = 1 }) === false &&
      refused(thrown(() => xs.vaultFlagged([null, null], NAMED)), { cls: xs.XSwapUnavailable }), `${recordedFlag}`)
  plainWords('B8')
})

console.log('--- C. the instruction is the wallet\'s own ---')
await group('C', async () => {
  const pools = xs.readPools(F.pools)
  const byAsset = (id) => pools.find((p) => p.asset === id)
  check('C1 the pool list reads as recorded: 44 pools, each with its depth as a whole number, and Ethereum\'s and Base\'s marked halted while still "Available"',
    pools.length === 44 && pools.every((p) => typeof p.asset === 'string' && typeof p.status === 'string' && typeof p.halted === 'boolean' && typeof p.rune === 'bigint') &&
      byAsset('BTC.BTC').rune === 2085910193951188n && byAsset('ETH.ETH').halted === true && byAsset('ETH.ETH').status === 'Available' && byAsset('TRON.TRX').halted === false &&
      pools.filter((p) => p.status === 'Staged').length === 8)
  // every pool open, so the text of the four halted coins can be read too
  const open = pools.map((p) => ({ ...p, halted: false }))
  const LIMIT = 123456789n
  const texts = {}
  const off = []
  for (const id of Object.keys(DEST)) {
    const to = asset(id)
    const e = thrown(() => xs.buildMemo({ to, pools: open, destination: DEST[id], limit: LIMIT, fee: FEE }))
    if (e !== null) { off.push(`${id}: refused, ${said(e)}`); continue }
    const r = xs.buildMemo({ to, pools: open, destination: DEST[id], limit: LIMIT, fee: FEE })
    const part = r.memo.split(':')
    texts[id] = r.memo
    const shape = part.length === 6 && part[0] === '=' && part[2] === DEST[id] && part[3] === `${LIMIT}/1/1` && part[4] === 't' && part[5] === '50' && r.limit === LIMIT
    const fits = new TextEncoder().encode(r.memo).length <= 80 && printable(r.memo)
    let name = part[1] === SHORT[id]
    if (SHORT[id] === undefined) {
      const dash = to.pool.indexOf('-')
      const tail = String(part[1]).slice(dash + 1)
      const contract = to.pool.slice(dash + 1)
      // CHAIN.TICKER- and then the END of the contract as the pool writes it: 6 characters or more, as many as 80 bytes hold
      name = String(part[1]).slice(0, dash + 1) === to.pool.slice(0, dash + 1) && tail.length >= 6 && contract.endsWith(tail) && (tail === contract || r.memo.length === 80) &&
        myResolve(part[1], MY_POOLS) === to.pool && xs.resolveAsset(part[1], open) === to.pool
    }
    if (!shape || !fits || !name) off.push(`${id}: ${r.memo}`)
  }
  check('C2 each of the eleven coins gets "=:COIN:the address given:the limit/1/1:t:50": the short code for a network\'s own coin, and for a token its chain, ticker and the end of its contract, as long as 80 bytes allow',
    off.length === 0 && Object.keys(texts).length === 11, off.join(' | '))
  check('C2b ...word for word on four of them',
    texts.btc === `=:b:${VEC.btc}:123456789/1/1:t:50` && texts.sol === `=:o:${SOL_ADDR}:123456789/1/1:t:50` && texts.trx === `=:tr:${VEC.tron}:123456789/1/1:t:50` &&
      texts['eth-usdc'] === `=:ETH.USDC-${asset('eth-usdc').pool.slice(-7)}:${VEC.evm}:123456789/1/1:t:50` && texts['eth-usdc'].length === 80, `${texts.btc} | ${texts['eth-usdc']}`)
  const pieces = Object.entries(texts).filter(([, m]) => !/:\d+(?:e\d+)?\/1\/1:t:50$/.test(m) || /\/1\/0:/.test(m)).map(([id]) => id)
  check('C2c every one of them asks for the swap in ONE piece ("/1/1"), never leaving the number of pieces to the network ("/1/0"): a swap the network splits can end part paid and part returned, and no least amount holds for it',
    pieces.length === 0 && Object.keys(texts).length === 11, pieces.join())
  const usdt = asset('tron-usdt')
  const full = xs.buildMemo({ to: usdt, pools: open, destination: VEC.tron, limit: 18395335473n, fee: FEE })
  check('C3 an instruction of exactly 80 bytes is allowed (dollars on TRON with an eleven-digit limit: twelve characters of the contract fit)',
    full.memo === `=:TRON.USDT-${usdt.pool.slice(-12)}:${VEC.tron}:18395335473/1/1:t:50` && full.memo.length === 80 && full.limit === 18395335473n, `${full.memo} (${full.memo.length})`)
  const tight = xs.buildMemo({ to: asset('base-usdc'), pools: open, destination: VEC.evm, limit: 1234567891234n, fee: FEE })
  const tightLimit = tight.memo.split(':')[3]?.split('/')[0] ?? ''
  check('C3b when the minimum can\'t be written in full beside six characters of the contract, it is written shorter and never higher: mantissa and exponent, five digits or more, rounded down, and what the wallet reports is what the text says',
    tight.memo.length <= 80 && /^[1-9]\d{4,}e\d+$/.test(tightLimit) && limitOf(tightLimit) === tight.limit && tight.limit <= 1234567891234n && tight.limit >= 1234500000000n &&
      xs.resolveAsset(tight.memo.split(':')[1], open) === asset('base-usdc').pool && tight.memo.split(':')[1].length >= 'BASE.USDC-'.length + 6, `${tight.memo} (${tight.memo.length}), limit ${tight.limit}`)
  // a whole fee, as the wallet would carry it, with a name of thirty characters: refused by its length, not by a part missing
  const NO_FIT = { cls: xs.XSwapRefused, re: /^This coin can['\u2019]t be swapped to from this wallet right now\.$/ }
  const long = thrown(() => xs.buildMemo({ to: asset('eth-usdc'), pools: open, destination: VEC.evm, limit: LIMIT, fee: { ...FEE, name: 'a-fee-name-of-thirty-character' } }))
  check('C3c an instruction that can\'t fit in 80 bytes is refused, never cut: a fee name of thirty characters, with everything else a fee needs, in the words for a coin the wallet can\'t swap to', refused(long, NO_FIT), said(long))
  // What a longer fee name costs. This suite's own sum: 80 bytes, less the parts every instruction has
  // ("=:", ":", the address, ":", "/1/1", ":", ":50"), less the coin's name (its short code, or CHAIN.TICKER-
  // and six characters of the contract), less 7 for the shortest form of a limit as long as the form's check
  // uses, 10^13 ("10000e9"). CLAUDE.md's table: with a 0x address USDC on Base fits a name of 3 characters at
  // most and USDC on Ethereum 4, every other coin 11; past that USDT on TRON goes, SOL past 16, Litecoin past 17.
  const PROBE = 10n ** 13n
  const mySum = (id) => 80 - (2 + 1 + DEST[id].length + 1 + 4 + 1 + 3) - (SHORT[id]?.length ?? (asset(id).pool.indexOf('-') + 1 + 6)) - 7
  const tableOff = []
  const longest = {}
  for (const id of Object.keys(DEST)) {
    longest[id] = 0
    for (let n = 1; n <= 30; n++) {
      const e = thrown(() => xs.buildMemo({ to: asset(id), pools: open, destination: DEST[id], limit: PROBE, fee: { ...FEE, name: 'k'.repeat(n) } }))
      if (e === null) {
        if (longest[id] !== n - 1) tableOff.push(`${id}: ${n} fits after ${n - 1} did not`)
        longest[id] = n
      } else if (!refused(e, NO_FIT)) tableOff.push(`${id}, ${n}: ${said(e)}`)
    }
    if (longest[id] !== mySum(id)) tableOff.push(`${id}: ${longest[id]} fit, this suite's sum says ${mySum(id)}`)
  }
  const told = { 'base-usdc': 3, 'eth-usdc': 4, 'tron-usdt': 11, sol: 16, ltc: 17 }
  check('C3d a longer fee name costs coins, and exactly as CLAUDE.md tables it (with a whole fee, the test wallet\'s addresses and a Solana address of 44 characters, the longest kind, at the limit the form\'s check uses): USDC on Base takes a name of 3 characters at most, USDC on Ethereum 4, USDT on TRON 11, SOL 16, Litecoin 17, every other coin more; each coin takes every shorter name, and refuses every longer one in the words for a coin it can\'t swap to; every figure is this suite\'s own sum, and a name of 30 fits nothing',
    tableOff.length === 0 && DEST.sol.length === 44 && Object.entries(told).every(([id, n]) => longest[id] === n) && Object.entries(longest).every(([id, n]) => n >= 3 && (id in told || n > 17)) && Object.values(longest).every((n) => n < 30),
    `${tableOff.slice(0, 3).join(' | ')} | ${big(longest)}`)
  // buildMemo's own guards, called directly: prepareXSwap checks the address and the rate before it does, so
  // only a call of its own shows that the instruction itself is never built for another network's address or
  // with a rate over 10% (feeOk), whoever calls it
  const elsewhere = Object.entries({ eth: VEC.ltc, 'tron-usdt': VEC.evm, ltc: VEC.btc, sol: VEC.tron, btc: VEC.doge, doge: VEC.ltc })
    .map(([id, dest]) => [id, thrown(() => xs.buildMemo({ to: asset(id), pools: open, destination: dest, limit: LIMIT, fee: FEE }))])
  const notOurs = (name) => new RegExp(`^That isn['\u2019]t one of this wallet['\u2019]s ${name} addresses, so the wallet stopped\\. Nothing was sent\\.$`)
  const dear = [1001, 5000, 10000].map((bps) => thrown(() => xs.buildMemo({ to: asset('btc'), pools: open, destination: VEC.btc, limit: LIMIT, fee: { ...FEE, bps } })))
  check('C3e the instruction is built only for an address of the coin swapped to, and with a fee rate of 10% at most, whoever asks for it: an address of another network (Litecoin\'s for ETH, a 0x one for USDT on TRON, Bitcoin\'s for Litecoin, TRON\'s for SOL, Dogecoin\'s for Bitcoin, Litecoin\'s for Dogecoin) is refused in the wallet\'s words, and a rate of 10.01%, 50% or 100% as swaps not switched on',
    elsewhere.every(([id, e]) => refused(e, { cls: xs.XSwapRefused, re: notOurs(asset(id).name) })) &&
      dear.every((e) => refused(e, { cls: xs.XSwapRefused, re: /^Swaps to other coins aren['\u2019]t switched on in this version of the wallet\.$/ })),
    [...elsewhere.map(([id, e]) => `${id}: ${said(e)}`), ...dear.map(said)].join(' | '))
  // The wallet's OWN fee, as registered (2026-12-16; J6 pins it): what C3d's table says its name costs,
  // tried on every coin with the fee the screens pass (xswapFee()), never a name of this suite's
  const ownFee = cfg.xswapFee?.()
  const ownOff = []
  for (const id of Object.keys(DEST)) {
    let memo = ''
    const e = thrown(() => { memo = xs.buildMemo({ to: asset(id), pools: open, destination: DEST[id], limit: PROBE, fee: ownFee }).memo })
    if (e !== null) ownOff.push(`${id}: ${said(e)}`)
    else if (new TextEncoder().encode(memo).length > 80 || !memo.endsWith(`:${cfg.XSWAP_NAME}:${cfg.XSWAP_FEE_BPS}`)) ownOff.push(`${id}: ${memo}`)
  }
  check('C3f the wallet\'s own fee name (xswapFee(), as registered) leaves all eleven coins a destination: each one\'s instruction fits in 80 bytes beside it at the limit the form\'s check uses, with the test wallet\'s addresses and a Solana address of 44 characters, and ends in that name and the 0.5% rate; and its length is within the shortest any coin takes (USDC on Base, 3), so the form marks no coin "can\'t be swapped to" for the name\'s sake',
    cfg.xswapOn?.() === true && Object.keys(DEST).length === 11 && ownOff.length === 0 && Object.values(longest).every((n) => cfg.XSWAP_NAME.length <= n),
    ownOff.slice(0, 3).join(' | ') || `"${cfg.XSWAP_NAME}"`)

  // the minimum as text
  const enc = (v, n) => xs.encodeLimit(v, n)
  const whole = [enc(402513n, 10), enc(402513n, 6), enc(1n, 1), enc(18892279411n, 11)]
  check('C4 a minimum that fits is written as it is', whole.map((r) => r.text).join() === '402513,402513,1,18892279411' && whole.map((r) => r.value).join() === '402513,402513,1,18892279411', big(whole))
  const shorter = [[18892279411n, 8], [18892279411n, 7], [123456789012345678n, 9], [99999999n, 7], [100000000000n, 8]].map(([v, n]) => ({ v, n, ...enc(v, n) }))
  const badShort = shorter.filter((r) => {
    const m = /^([1-9]\d*)e(\d+)$/.exec(r.text)
    if (m === null || r.text.length > r.n || (m[1].length < 5 && r.value !== r.v)) return true
    const unit = 10n ** BigInt(m[2])
    // rounded DOWN at its own exponent: never above what was asked, and less than one unit below it
    return r.value !== BigInt(m[1]) * unit || r.value > r.v || r.v - r.value >= unit || r.value === 0n
  })
  check('C4b one that doesn\'t fit becomes mantissa and exponent within the room given: five digits or more, rounded DOWN (a higher minimum could refund a good swap), and the value reported is the value written', badShort.length === 0, big(shorter))
  const noRoom = [[18892279411n, 6], [12345n, 4], [0n, 10], [-5n, 10]].filter(([v, n]) => !(thrown(() => enc(v, n)) instanceof Error)).map(([v, n]) => `${v} in ${n}: ${big(enc(v, n))}`)
  check('C4c no room for five digits, a minimum of 0 or a negative one: refused (a swap with no minimum takes any price)', noRoom.length === 0, noRoom.join(' | '))

  // how the network reads an asset
  const P = (a, rune, status = 'Available') => ({ asset: a, status, halted: false, rune })
  const REAL = 'ETH.USDC-0XA0B86991C6218B36C1D19D4A2E9EB0CE3606EB48'
  const FAKE = 'ETH.USDC-0XDEADBEEF00000000000000000000000CE3606EB48'
  const base = [P('BTC.BTC', 9n), P('ETH.ETH', 9n), P(REAL, 100n), P('ETH.USDT-0XDAC17F958D2EE523A2206206994597C13D831EC7', 500n), P('BSC.USDC-0X8AC76A51CC950D9822D68B83FE1AD97B32CD580D', 900n)]
  const res = (text, list) => xs.resolveAsset(text, list)
  const agree = (text, list) => res(text, list) === myResolve(text, list)
  check('C5 an asset reads as the network reads it: the exact pool, or chain, ticker and the end of the contract in either letter case; the start of a contract, another ticker or another chain matches nothing',
    res('BTC.BTC', base) === 'BTC.BTC' && res(REAL, base) === REAL && res('ETH.USDC-06EB48', base) === REAL && res('ETH.USDC-06eb48', base) === REAL && res('ETH.USDC-0XA0B8', base) === null &&
      res('ETH.USDT-06EB48', base) === null && res('BSC.USDC-06EB48', base) === null && res('DOGE.DOGE', base) === null &&
      ['BTC.BTC', REAL, 'ETH.USDC-06EB48', 'ETH.USDC-0XA0B8', 'ETH.USDT-06EB48', 'BSC.USDC-06EB48', 'ETH.USDT-831EC7'].every((t) => agree(t, base)))
  const deeper = [...base, P(FAKE, 200n)]
  const deeperStaged = [...base, P(FAKE, 200n, 'Staged')]
  const shallower = [...base, P(FAKE, 50n)]
  check('C5b where two pools end alike the deeper one wins, staged or not, so a look-alike with more in it takes the short name; the full name still reads as itself',
    res('ETH.USDC-06EB48', deeper) === FAKE && res('ETH.USDC-06EB48', deeperStaged) === FAKE && res('ETH.USDC-06EB48', shallower) === REAL && res(REAL, deeper) === REAL && res('ETH.USDC-0CE3606EB48', deeper) === FAKE)

  // ...so the wallet's own text has to be readable one way only
  const realUsdt = byAsset(usdt.pool)
  const twin = `TRON.USDT-TXYZ${usdt.pool.slice(-30)}`
  const ask = (list) => thrown(() => xs.buildMemo({ to: usdt, pools: list, destination: VEC.tron, limit: 18395335473n, fee: FEE }))
  const withTwin = (rune, status = 'Available') => [...open, { asset: twin, status, halted: false, rune }]
  check('C6 a look-alike pool that ends like the real one for longer than the instruction has room refuses the swap, whether it is deeper (the network would swap to IT), shallower, or only staged',
    refused(ask(withTwin(realUsdt.rune + 1n))) && refused(ask(withTwin(1n))) && refused(ask(withTwin(realUsdt.rune * 2n, 'Staged'))), [ask(withTwin(realUsdt.rune + 1n)), ask(withTwin(1n))].map(said).join(' | '))
  check('C6b ...a pool of another ticker with the same ending does not, and a pool list without the token wanted refuses',
    ask([...open, { asset: `TRON.USDD-TXYZ${usdt.pool.slice(-30)}`, status: 'Available', halted: false, rune: realUsdt.rune * 2n }]) === null && refused(ask(open.filter((p) => p.asset !== usdt.pool))))
  const odd = {
    'an address with an accented letter': { destination: `${VEC.btc.slice(0, -1)}\u00e9` },
    'an address behind a right-to-left override': { destination: `\u202e${VEC.btc}` },
    'an address with a line break': { destination: `${VEC.btc}\n` },
    'an address with a delete character': { destination: `${VEC.btc}\u007f` },
    'a fee name in another alphabet': { fee: { name: '\u0442', bps: 50 } },
    'a minimum of 0': { limit: 0n },
    'a negative minimum': { limit: -1n },
  }
  const written = Object.entries(odd).filter(([, o]) => !refused(thrown(() => xs.buildMemo({ to: asset('btc'), pools: open, destination: VEC.btc, limit: LIMIT, fee: FEE, ...o })))).map(([label]) => label)
  check(`C7 nothing but printable ASCII goes into an instruction, and no minimum of 0: ${Object.keys(odd).length} such requests are refused`, written.length === 0, written.join(', '))

  const back = xs.parseMemo(texts.btc)
  const backFull = xs.parseMemo(full.memo)
  const backTight = xs.parseMemo(tight.memo)
  check('C8 an instruction reads back into its parts: coin, address, limit (the short form as its value), 1 and 1, the fee name and 50',
    back !== null && back.asset === 'b' && back.destination === VEC.btc && back.limit === 123456789n && back.interval === '1' && back.quantity === '1' && back.name === 't' && back.bps === 50 &&
      backFull?.asset === `TRON.USDT-${usdt.pool.slice(-12)}` && backFull.destination === VEC.tron && backFull.limit === 18395335473n && backTight?.limit === tight.limit && backTight.destination === VEC.evm, big(back))
  const unread = ['', 'hello', '=:b', `=:b:${VEC.btc}`, `=:b:${VEC.btc}:12x/1/1:t:50`, `=:b:${VEC.btc}:100/1/1:t:fifty`].filter((m) => xs.parseMemo(m) !== null)
  check('C8b text that is not one reads as nothing', unread.length === 0, unread.join(' | '))
  const split = xs.parseMemo(texts.btc.replace('/1/1:', '/1/0:'))
  check('C8c the same text asking for any number of pieces reads back as that (quantity 0), so the wallet\'s own comparison can tell it from what it wrote', split !== null && split.quantity === '0' && split.limit === 123456789n, big(split))
  plainWords('C9')
})

console.log('--- D. the transaction ---')
// What the wallet has to find in its own bytes before it shows them for signing.
const differs = (chain, d, want) => {
  const bad = []
  if (d.version !== chain.txVersion) bad.push('version')
  if (d.locktime !== 0) bad.push('locktime')
  if (d.inputs.some((i) => i.sequence !== 0xffffffff)) bad.push('sequence')
  if (d.vault.address !== want.vault) bad.push('the address paid')
  if (d.vault.value !== want.amount) bad.push('the amount')
  if (want.change === 0n ? d.change !== null : d.change === null || d.change.address !== want.refund || d.change.value !== want.change) bad.push('the change')
  if (d.memo !== want.memo) bad.push('the instruction')
  if (d.outputCount !== (want.change === 0n ? 2 : 3)) bad.push('the number of outputs')
  return bad
}
const D_MEMO = `=:b:${VEC.btc}:404545/1/1:t:50`
const D_CASES = [
  { chain: BTC, amount: 400000n, values: [20000n, 300000n, 250000n], rate: 5n },
  { chain: LTC, amount: 550000000n, values: [10000000n, 400000000n, 300000000n], rate: 36n },
  { chain: DOGE, amount: 400000000000n, values: [10000000000n, 300000000000n, 250000000000n], rate: 2000n },
]
for (const { chain, amount, values, rate } of D_CASES) {
  await group(`D ${chain.id}`, async () => {
    const c = chain.id
    const memo = c === 'btc' ? `=:l:${VEC.ltc}:530813491/1/1:t:50` : D_MEMO
    const vault = entry(F.inbound.liquify, NET_CHAIN[c]).address
    const w = walletOf(chain, values)
    // a coin still confirming, larger than all the rest: it must not be spent
    const young = { ...walletOf(chain, [amount * 10n], 0xd0).utxos[0], confirmed: false }
    const youngKey = deriveAt(chain, 0, 1)
    const keyFor = (u) => (u === young || u.txid === young.txid ? youngKey : w.keyFor(u))
    const args = { chain, utxos: [...w.utxos, young], keyFor, vaultAddress: vault, amount, memo, feeRate: rate, maxFee: amount / 20n }
    const built = tb.buildSwapTx(args)
    const tx = read(chain, built.hex)
    const first = w.utxos[1] // the largest confirmed coin
    const second = w.utxos[2]
    const total = first.value + second.value
    check(`D1 ${c}: two inputs, largest first, both confirmed coins; the coin still confirming is left alone though it is the largest`,
      tx.raw.inputs.length === 2 && hex.encode(tx.raw.inputs[0].txid) === first.txid && tx.raw.inputs[0].index === first.vout && hex.encode(tx.raw.inputs[1].txid) === second.txid &&
        !tx.raw.inputs.some((i) => hex.encode(i.txid) === young.txid), tx.raw.inputs.map((i) => hex.encode(i.txid).slice(0, 8)).join())
    check(`D2 ${c}: output 0 pays the swap network's address the exact amount, output 1 returns the change to the FIRST input's own address, and the last output is the instruction, worth 0, in one push`,
      tx.outs.length === 3 && tx.outs[0].address === vault && tx.outs[0].value === amount && tx.outs[1].address === first.address && tx.outs[1].value === total - amount - built.fee &&
        tx.outs[2].value === 0n && tx.outs[2].script === opReturn(memo) && first.address !== deriveAt(chain, 0, 0).address, big(tx.outs))
    check(`D3 ${c}: every sequence is final (0xffffffff), locktime 0, version ${chain.txVersion}`,
      tx.raw.inputs.every((i) => i.sequence === 0xffffffff) && tx.raw.lockTime === 0 && tx.raw.version === chain.txVersion, `${tx.raw.inputs.map((i) => i.sequence.toString(16)).join()} ${tx.raw.lockTime} v${tx.raw.version}`)
    const signer = (i) => (chain.addressType === 'p2wpkh' ? hex.encode(tx.raw.witnesses?.[i]?.[1] ?? new Uint8Array(0)) : hex.encode(tx.raw.inputs[i].finalScriptSig).slice(-66))
    check(`D4 ${c}: each input is signed with its own address's key`, signer(0) === hex.encode(w.keyFor(first).publicKey) && signer(1) === hex.encode(w.keyFor(second).publicKey))
    check(`D5 ${c}: what it reports is what the bytes say: the id, the address paid, the amount, the change, the fee, the refund address and the instruction`,
      built.txid === tx.txid && built.toAddress === vault && built.amount === amount && built.change === tx.outs[1].value && built.fee === total - amount - built.change && built.refundAddress === first.address && built.memo === memo, big({ ...built, hex: undefined }))
    const paid = BigInt(built.vbytes) * rate
    check(`D6 ${c}: the fee is its size at the rate asked, within 2 vB, the size is the real one, and it is under the most allowed`,
      (built.fee >= paid ? built.fee - paid : paid - built.fee) <= 2n * rate && built.vbytes >= tx.vsize && built.vbytes <= tx.vsize + 5 && built.fee >= BigInt(tx.vsize) * rate && built.fee <= args.maxFee, `fee ${built.fee}, ${built.vbytes} vB reported, ${tx.vsize} real`)
    const d = tb.decodeSwapTx(chain, built.hex)
    const want = { vault, amount, refund: first.address, change: built.change, memo }
    check(`D7 ${c}: read back from the bytes alone it is the same transaction, and nothing differs from what was asked`,
      d.txid === tx.txid && d.version === chain.txVersion && d.locktime === 0 && d.outputCount === 3 && d.inputs.length === 2 && d.inputs[0].prevTxid === first.txid && d.inputs[0].prevVout === first.vout &&
        d.inputs[1].prevTxid === second.txid && d.inputs.every((i) => i.sequence === 0xffffffff) && d.vault.address === vault && d.vault.value === amount && d.change?.address === first.address &&
        d.change.value === built.change && d.memo === memo && differs(chain, d, want).length === 0, big(d))

    // a builder that went wrong, or bytes changed on the way to the screen
    const thief = stranger(chain, 5)
    const twist = {
      'the address paid': (r) => { r.outputs[0].script = scriptOf(chain, thief) },
      'the amount': (r) => { r.outputs[0].amount -= 1n },
      'the change (address)': (r) => { r.outputs[1].script = scriptOf(chain, thief) },
      'the change (amount)': (r) => { r.outputs[1].amount -= 1n },
      'the instruction (one character of the address)': (r) => { const s = Uint8Array.from(r.outputs[2].script); s[12] = s[12] === 0x71 ? 0x70 : 0x71; r.outputs[2].script = s },
      'the instruction (another receiver)': (r) => { r.outputs[2].script = hex.decode(opReturn(memo.replace(c === 'btc' ? VEC.ltc : VEC.btc, stranger(c === 'btc' ? LTC : BTC, 6)))) },
      'the instruction (a lower limit)': (r) => { r.outputs[2].script = hex.decode(opReturn(memo.replace(/:\d+\/1\/1/, ':1/1/1'))) },
      'the instruction (any number of pieces)': (r) => { r.outputs[2].script = hex.decode(opReturn(memo.replace('/1/1:', '/1/0:'))) },
      'the instruction (another fee name)': (r) => { r.outputs[2].script = hex.decode(opReturn(memo.replace(':t:50', ':x:50'))) },
      'the instruction (worth 1, not 0)': (r) => { r.outputs[2].amount = 1n },
      'the instruction (two pushes)': (r) => { r.outputs[2].script = Uint8Array.from([0x6a, 0x01, 0x41, 0x01, 0x42]) },
      'the instruction (not last)': (r) => { r.outputs = [r.outputs[0], r.outputs[2], r.outputs[1]] },
      'the instruction (gone)': (r) => { r.outputs = r.outputs.slice(0, 2) },
      'a fourth output': (r) => { r.outputs = [r.outputs[0], r.outputs[1], { amount: 1000000n, script: scriptOf(chain, thief) }, r.outputs[2]] },
      'a sequence that allows replacement': (r) => { r.inputs[0].sequence = 0xfffffffd },
      'a locktime': (r) => { r.lockTime = 1 },
    }
    const unseen = Object.entries(twist).filter(([, edit]) => differs(chain, tb.decodeSwapTx(chain, change(built.hex, edit)), want).length === 0).map(([label]) => label)
    check(`D8 ${c}: ${Object.keys(twist).length} changes to those bytes each show in what the wallet reads back, so its own comparison before signing can't miss one`, unseen.length === 0, unseen.join(', '))
    const reads = (edit) => tb.decodeSwapTx(chain, change(built.hex, edit))
    check(`D8b ${c}: an instruction that is worth something, comes in two pushes, holds a byte that isn't printable, or isn't the last output reads as no instruction at all`,
      reads(twist['the instruction (worth 1, not 0)']).memo === null && reads(twist['the instruction (two pushes)']).memo === null && reads(twist['the instruction (not last)']).memo === null &&
        reads((r) => { r.outputs[2].script = Uint8Array.from([0x6a, 0x03, 0x3d, 0x07, 0x62]) }).memo === null)
    check(`D8c ${c}: bytes that are no transaction are refused, not read`, ['', 'zz', built.hex.slice(0, 40), 'deadbeef'].every((h) => thrown(() => tb.decodeSwapTx(chain, h)) instanceof Error))

    // change too small to be worth an output goes to the miners, and the instruction moves up
    const one = walletOf(chain, [amount * 3n], 0xb0)
    const roomy = tb.buildSwapTx({ ...args, utxos: one.utxos, keyFor: one.keyFor })
    // one coin that covers the amount and the fee with half the dust limit to spare
    const lone = walletOf(chain, [amount + roomy.fee + chain.dustLimit / 2n], 0xb4)
    const folded = tb.buildSwapTx({ ...args, utxos: lone.utxos, keyFor: lone.keyFor })
    const ft = read(chain, folded.hex)
    const fd = tb.decodeSwapTx(chain, folded.hex)
    check(`D9 ${c}: change under the dust limit is left to the miners: two outputs, the instruction second, no change reported, the fee the whole remainder, the refund address still the first input's`,
      ft.outs.length === 2 && ft.outs[0].address === vault && ft.outs[0].value === amount && ft.outs[1].script === opReturn(memo) && ft.outs[1].value === 0n && folded.change === 0n &&
        folded.fee === lone.utxos[0].value - amount && folded.refundAddress === lone.utxos[0].address && fd.change === null && fd.outputCount === 2 && fd.memo === memo &&
        differs(chain, fd, { vault, amount, refund: lone.utxos[0].address, change: 0n, memo }).length === 0, `${ft.outs.length} outputs, fee ${folded.fee}, change ${folded.change}`)

    const build = (o) => thrown(() => tb.buildSwapTx({ ...args, ...o }))
    const waiting = build({ amount: values.reduce((a, b) => a + b, 0n) + 1000n })
    check(`D10 ${c}: an amount only the confirming coin could cover is refused, saying coins are still confirming; one nothing could cover is refused too`,
      waiting instanceof Error && /still confirming/i.test(waiting.message) && !JARGON.test(waiting.message) && build({ amount: amount * 20n, maxFee: amount }) instanceof Error, said(waiting))
    const dear = build({ maxFee: built.fee - 1n })
    check(`D11 ${c}: a miner fee one unit over the most allowed is refused in plain words; exactly the most allowed is not`, dear instanceof Error && !JARGON.test(dear.message) && build({ maxFee: built.fee }) === null, said(dear))
    const sized = [1, 75, 76, 80].map((n) => {
      const text = `=:${'x'.repeat(78)}`.slice(0, n)
      const e = build({ memo: text })
      return e === null && read(chain, tb.buildSwapTx({ ...args, memo: text }).hex).outs[2].script === opReturn(text) && tb.decodeSwapTx(chain, tb.buildSwapTx({ ...args, memo: text }).hex).memo === text
    })
    check(`D12 ${c}: an instruction of 1, 75, 76 or 80 bytes is carried whole in one push (the longer two need the one-byte length form)`, sized.every(Boolean), sized.join())
    const badMemo = { 'empty': '', '81 bytes': `=:${'x'.repeat(79)}`, 'an accented letter': `=:b:${VEC.btc}:1/1/1:\u00e9:50`, 'a line break': `=:b:${VEC.btc}\n:1/1/1:t:50`, 'a right-to-left override': `=:b:\u202e${VEC.btc}:1/1/1:t:50` }
    const carried = Object.entries(badMemo).filter(([, m]) => build({ memo: m }) === null).map(([label]) => label)
    check(`D13 ${c}: an instruction that is empty, 81 bytes, or holds anything but printable ASCII is not signed`, carried.length === 0, carried.join(', '))
    const wrongKey = build({ keyFor: (u) => (u.txid === first.txid ? w.keyFor(second) : keyFor(u)) })
    const elsewhere = build({ utxos: [{ ...first, address: stranger(chain, 8) }, second], keyFor: (u) => (u.txid === first.txid ? w.keyFor(first) : keyFor(u)) })
    check(`D14 ${c}: the first input's address is where a refund goes, so a key that doesn't own it is refused, and so is a coin listed under an address its key doesn't own`, wrongKey instanceof Error && elsewhere instanceof Error, `${said(wrongKey)} | ${said(elsewhere)}`)
    check(`D15 ${c}: an address of another network in place of the swap network's is refused`, build({ vaultAddress: entry(F.inbound.liquify, c === 'ltc' ? 'BTC' : 'LTC').address }) instanceof Error && build({ vaultAddress: '' }) instanceof Error)
    if (c === 'btc') {
      const test = CHAINS['btc-testnet']
      const tw = walletOf(test, values)
      const onTest = thrown(() => tb.buildSwapTx({ ...args, chain: test, utxos: tw.utxos, keyFor: tw.keyFor, vaultAddress: tw.keys[0].address }))
      check('D16 btc: a practice network is refused: the swap network would take real instructions from practice coins nowhere', onTest instanceof Error, said(onTest))
    }
    if (c === 'doge') {
      const noRaw = build({ utxos: [{ ...first, rawTxHex: undefined }, second] })
      const otherRaw = build({ utxos: [{ ...first, rawTxHex: second.rawTxHex }, second] })
      const paysElse = fund(first.value, scriptOf(chain, stranger(chain, 9)), 0xe0)
      const notOurs = build({ utxos: [{ ...first, txid: paysElse.txid, rawTxHex: paysElse.hex }, second] })
      check('D17 doge: a coin without its funding transaction, with one that hashes to another id, or whose funding transaction pays another address than the one listed, is not signed for',
        noRaw instanceof Error && otherRaw instanceof Error && notOurs instanceof Error, [noRaw, otherRaw, notOurs].map(said).join(' | '))
    }
  })
}

console.log('--- E. the limits ---')
const QUOTE = (name) => F.quotes[name].body
const ONE_PIECE = (name) => F.quotesOnePiece[name].body
// the pool a recorded question was about, by its full name (a question may use a short one)
const poolAsked = (text) => F.pools.map((p) => p.asset).find((a) => a === text || a.split('-')[0] === text)
await group('E', async () => {
  const q = xs.readQuote(QUOTE('DOGE.DOGE>BTC.BTC fee'))
  check('E1 a recorded quote reads as its figures: the coin it is for, what to expect, the three costs and their total, the smallest amount, the time it takes',
    q.asset === 'BTC.BTC' && q.expected === 406578n && q.fees.affiliate === 2048n && q.fees.outbound === 989n && q.fees.liquidity === 820n && q.fees.total === 3857n && q.minIn === 5841993358n && q.dust === 100000000n &&
      q.gasRate === 750000n && q.seconds === 120 && (q.expiry === 1796769671 || q.expiry === 1796769671000), big(q))
  const readsAll = [...Object.entries(F.quotes), ...Object.entries(F.quotesOnePiece).map(([k, v]) => [`one piece: ${k}`, v])].filter(([, v]) => v.status === 200).map(([k, v]) => [k, xs.readQuote(v.body), v.body, v.ask])
  check(`E1b all ${readsAll.length} recorded quotes read (13 asked the older way, 5 asked for one piece), each total being the sum of its three costs, and each naming the pool that was asked about`,
    readsAll.length === 18 && readsAll.every(([, r, b, ask]) => r.expected === BigInt(b.expected_amount_out) && r.fees.total === r.fees.affiliate + r.fees.outbound + r.fees.liquidity && r.minIn === BigInt(b.recommended_min_amount_in) &&
      r.asset === b.fees.asset && r.asset === poolAsked(ask.to_asset)), readsAll.filter(([, r, , ask]) => r.asset !== poolAsked(ask.to_asset)).map(([k]) => k).join())
  const good = QUOTE('DOGE.DOGE>BTC.BTC fee')
  const broken = {
    'nothing': null, 'a line of text': 'upstream error', 'an empty answer': {}, 'a refusal': JSON.parse(F.quotes['halted: BTC.BTC>ETH.ETH fee'].text),
    'no amount to expect': { ...good, expected_amount_out: undefined }, 'an amount with letters': { ...good, expected_amount_out: '4065x8' }, 'a negative amount': { ...good, expected_amount_out: '-406578' },
    'an amount with a decimal point': { ...good, expected_amount_out: '406578.5' }, 'no costs': { ...good, fees: undefined }, 'a cost with letters': { ...good, fees: { ...good.fees, total: 'lots' } },
    'no expiry': { ...good, expiry: undefined }, 'no smallest amount': { ...good, recommended_min_amount_in: undefined },
    'no word on which coin it is for': { ...good, fees: { ...good.fees, asset: undefined } }, 'a coin that is no text': { ...good, fees: { ...good.fees, asset: 7 } },
  }
  const readAnyway = Object.entries(broken).filter(([, a]) => !refused(thrown(() => xs.readQuote(a)), { cls: xs.XSwapUnavailable })).map(([label]) => label)
  check(`E2 ${Object.keys(broken).length} answers that are no quote are refused as "try later" (XSwapUnavailable), never read as figures`, readAnyway.length === 0, readAnyway.join(', '))

  const NOW = (1796769671 - 300) * 1000
  const base = { from: 'doge', amount: 400000000000n, quote: q, fee: FEE, outboundFee: 513871036n, now: NOW }
  const ok = xs.checkQuote(base)
  check('E3 the least the swap can pay is what the quote expects less 1% (0.00402512 BTC); the limit to write is higher (0.00404545: Kailah\'s fee put back on top, with room for twice the payout fee); and the cost is the quote\'s total against what it would be without costs (0.94%)',
    ok.minimum === 402512n && ok.minimum === (406578n * 9900n) / 10000n && ok.limit === 404545n && ok.limit === myLimit(406578n, 989n) && ok.minimum === myLeast(ok.limit, 989n) && ok.costBps >= 93 && ok.costBps <= 94, big(ok))

  // The limit, and what it leaves. The network holds a swap to the limit BEFORE it takes Kailah's fee.
  const usdtQ = xs.readQuote(QUOTE('BTC.BTC>TRON.USDT fee'))
  const O = usdtQ.fees.outbound
  const L = xs.swapLimit({ expected: usdtQ.expected, outbound: O, bps: 50 })
  const least = xs.leastPayout({ limit: L, outbound: O, bps: 50, step: 100n })
  check('E3b on the recorded quote for dollars on TRON (185.81146943 expected, 2.750696 to pay out) the limit is 184.90538864 and the least payout 183.953354: 1% under the quote, cut down to the millionth the network pays that coin in. By the wallet\'s sums and by this suite\'s own',
    usdtQ.expected === 18581146943n && O === 275069600n && L === 18490538864n && L === myLimit(usdtQ.expected, O) && least === 18395335400n && least === myLeast(L, O, 100n) &&
      xs.leastPayout({ limit: L, outbound: O, bps: 50, step: 1n }) === 18395335473n, `${L}, ${least}`)
  const oldRule = (usdtQ.expected * 9900n) / 10000n
  const oldWorst = networkPays(oldRule + O, O, oldRule, 50n, 100n)
  const newWorst = networkPays(L + 2n * O, 2n * O, L, 50n, 100n)
  check('E3c why the limit is not simply "the quote less 1%": by the model, a swap that only just reaches THAT limit is paid Kailah\'s fee less again, 1.5% under the quote (183.02 where 183.95 was shown). With the limit as now written the least the network can pay is the figure shown, to the unit, and a swap one unit short of the limit comes back',
    oldWorst === 18301983400n && oldWorst * 10000n < usdtQ.expected * 9851n && newWorst === least && networkPays(L + O, O, L, 50n, 100n) >= least && networkPays(L, 0n, L, 50n, 100n) >= least &&
      networkPays(L + O - 1n, O, L, 50n, 100n) === null, `the old rule could pay ${oldWorst}; now ${newWorst}`)
  const tripled = networkPays(L + 3n * O, 3n * O, L, 50n, 100n)
  check('E3d the two figures allow for the payout fee doubling between the quote and the swap, and no further: at three times the quoted fee the network could pay under the least shown, by half a percent of the rise (0.0137 dollars here)',
    tripled !== null && tripled < least && least - tripled <= (50n * O) / 10000n + 100n && least - tripled >= (50n * O) / 10000n - 100n, `${least} shown, ${tripled} paid`)
  // in bulk, against the model
  const roll = dice(7)
  const off = { sums: [], over: [], low: [], short: [], loose: [], kept: [], cut: [] }
  const cuts = { n: 0, under: 0 }
  let tried = 0
  for (let i = 0; i < 20000; i++) {
    const b = [50n, 50n, 50n, 1n, 15n, 80n, 100n, 300n, 1000n][Number(roll(9n))]
    const expected = [roll(2000n) + 200n, roll(10n ** 6n) + 200n, roll(10n ** 13n) + 10n ** 6n][Number(roll(3n))]
    const out = [0n, roll(51n), roll(10n ** 9n)][Number(roll(3n))]
    const step = roll(2n) === 0n ? 1n : 100n
    const promise = (expected * 9900n) / 10000n
    const limit = xs.swapLimit({ expected, outbound: out, bps: Number(b) })
    const shown = xs.leastPayout({ limit, outbound: out, bps: Number(b), step })
    // the least the network could pay under a limit: the swap only just passes, or passes by a little, with the payout fee anywhere from nothing to twice the quoted one
    const worstUnder = (lim) => {
      let worst = null
      for (const fee of [0n, out, 2n * out]) for (const more of [0n, 1n, 2n, roll(1000n)]) {
        const pays = networkPays(lim + fee + more, fee, lim, b, step)
        if (pays === null) return null
        if (worst === null || pays < worst) worst = pays
      }
      return worst
    }
    const worst = worstUnder(limit)
    const label = `#${i}: b ${b}, expected ${expected}, payout fee ${out}, step ${step}: limit ${limit}, shown ${shown}, model ${worst}`
    tried++
    if (limit !== myLimit(expected, out, b) || shown !== myLeast(limit, out, step, b)) off.sums.push(label)
    if (worst === null || shown > worst) off.over.push(label)
    if (worst !== null && worst - shown > step) off.low.push(label)
    if (shown < promise - (promise % step)) off.short.push(label)
    if (limit > 1n && xs.leastPayout({ limit: limit - 1n, outbound: out, bps: Number(b), step: 1n }) >= promise) off.loose.push(label)
    if (networkPays(limit + out - 1n, out, limit, b, step) !== null) off.kept.push(label)
    // a limit the instruction had to write shorter: the least payout follows the limit as WRITTEN
    if (limit >= 10n ** 9n) {
      const written = xs.encodeLimit(limit, 8).value
      const shownCut = xs.leastPayout({ limit: written, outbound: out, bps: Number(b), step })
      const worstCut = worstUnder(written)
      cuts.n++
      if (worstCut !== null && worstCut < shown) cuts.under++
      if (written > limit || shownCut > shown || worstCut === null || shownCut > worstCut || worstCut - shownCut > step) off.cut.push(`${label}; written ${written}, shown ${shownCut}, model ${worstCut}`)
    }
  }
  const offAll = Object.entries(off).filter(([, l]) => l.length > 0).map(([k, l]) => `${k}: ${l.length}, e.g. ${l[0]}`)
  check(`E3e ${tried} made-up quotes against this suite's model of the network (fees of 0.01% to 10%, amounts from 200 units to 100,000 coins, a payout fee from nothing to 10 coins, coins paid to the unit and to the millionth): the wallet's two figures are this suite's own sums; the least payout is never more than the network could pay with the payout fee anywhere up to twice the quoted one, and never more than one step under it; with the limit written whole it is never under the quote less 1%; a limit one unit lower would break that; a swap one unit short of the limit comes back`,
    tried === 20000 && offAll.length === 0, offAll.join(' | '))
  check(`E3f ...and where the instruction has room for only eight characters of the limit (${cuts.n} of those quotes), the limit written is lower; in ${cuts.under} of them the network could then pay LESS than the first figure, which is why the least payout is worked out again from the limit as written: that figure is never above the first, and still never more than the network could pay`,
    cuts.n > 3000 && cuts.under * 2 > cuts.n && off.cut.length === 0, off.cut.slice(0, 2).join(' | '))
  const noSums = {
    'nothing expected': () => xs.swapLimit({ expected: 0n, outbound: 1n, bps: 50 }),
    'a negative amount expected': () => xs.swapLimit({ expected: -5n, outbound: 1n, bps: 50 }),
    'an amount that is a number with a fraction\'s kind, not a count of units': () => xs.swapLimit({ expected: 406578, outbound: 989n, bps: 50 }),
    'a negative payout fee': () => xs.swapLimit({ expected: 406578n, outbound: -1n, bps: 50 }),
    'no fee rate': () => xs.swapLimit({ expected: 406578n, outbound: 989n, bps: 0 }),
    'a fee rate of 100%': () => xs.swapLimit({ expected: 406578n, outbound: 989n, bps: 10000 }),
    'a limit of 0': () => xs.leastPayout({ limit: 0n, outbound: 989n, bps: 50, step: 1n }),
    'a step of 0': () => xs.leastPayout({ limit: 404545n, outbound: 989n, bps: 50, step: 0n }),
    'a step that is not a count of units': () => xs.leastPayout({ limit: 404545n, outbound: 989n, bps: 50, step: 100 }),
  }
  const summed = Object.entries(noSums).filter(([, f]) => !refused(thrown(f), { cls: xs.XSwapRefused })).map(([label]) => label)
  check(`E3g figures that are no quote's are refused, never worked with (${Object.keys(noSums).length} cases), and a payout fee larger than the limit could carry leaves 0, never a figure below nothing`,
    summed.length === 0 && xs.leastPayout({ limit: 10n, outbound: 10n ** 9n, bps: 50, step: 1n }) === 0n, summed.join(', '))
  const formUsdt = xs.checkQuote({ from: 'btc', amount: 400000n, quote: usdtQ, fee: FEE, outboundFee: 1490n, now: (QUOTE('BTC.BTC>TRON.USDT fee').expiry - 300) * 1000 })
  const strange = thrown(() => xs.checkQuote({ ...base, quote: { ...q, asset: 'XRP.XRP' } }))
  check('E3h the check of a quote hands back both figures, the limit to write and the least payout to show, the second already cut to the step of the coin the quote is for; a quote for a coin the wallet doesn\'t swap to is refused as unreadable',
    formUsdt.limit === L && formUsdt.minimum === least && formUsdt.minimum % 100n === 0n && ok.minimum % 100n !== 0n && refused(strange, { cls: xs.XSwapUnavailable }), `${big(formUsdt)} | ${said(strange)}`)
  const quoteOf = (o) => ({ ...q, ...o })
  const feesOf = (affiliate, outbound, liquidity, total = affiliate + outbound + liquidity) => ({ affiliate, outbound, liquidity, total })
  const no = (o, label) => { const e = thrown(() => xs.checkQuote({ ...base, ...o })); return refused(e) ? null : `${label}: ${e === null ? 'accepted' : said(e)}` }
  const yes = (o, label) => { const e = thrown(() => xs.checkQuote({ ...base, ...o })); return e === null ? null : `${label}: ${said(e)}` }
  const report = (list) => list.filter((x) => x !== null).join(' | ')
  const small = { outboundFee: 1n }
  const e4 = report([no({ ...small, amount: 5841993357n }, 'one under the smallest amount'), yes({ ...small, amount: 5841993358n }, 'the smallest amount'),
    no({ ...small, amount: 250000000n, quote: quoteOf({ minIn: 5n, dust: 250000000n }) }, 'the quote\'s dust threshold itself'), yes({ ...small, amount: 250000001n, quote: quoteOf({ minIn: 5n, dust: 250000000n }) }, 'one over the quote\'s dust threshold'),
    no({ ...small, amount: 250000001n, quote: quoteOf({ minIn: 250000002n, dust: 250000000n }) }, 'over dust but under the smallest amount')])
  check('E4 the amount must reach the quote\'s own smallest amount, and be more than the network\'s dust threshold, whichever is larger', e4 === '', e4)
  // The network never credits and never returns a deposit under its dust limit, so the wallet holds
  // that limit itself: a quote that says 0 (or 1) lowers nothing.
  const zeros = quoteOf({ minIn: 1n, dust: 0n })
  const DUST = { btc: 1000n, ltc: 100000n, doge: 100000000n }
  const e4b = report(['btc', 'ltc', 'doge'].flatMap((from) => [
    no({ ...small, from, amount: DUST[from], quote: zeros }, `${from}: the network's dust limit itself, with a quote that says 0`),
    no({ ...small, from, amount: DUST[from] - 1n, quote: zeros }, `${from}: one under it`),
    yes({ ...small, from, amount: DUST[from] + 1n, quote: zeros }, `${from}: one over it`),
    no({ ...small, from, amount: DUST[from], quote: quoteOf({ minIn: 1n, dust: 1n }) }, `${from}: the limit itself, with a quote that says 1`),
  ]))
  const atDust = thrown(() => xs.checkQuote({ ...base, ...small, amount: 100000000n, quote: zeros }))
  check('E4b ...and never under the network\'s dust limit as the wallet itself holds it (0.00001 BTC, 0.001 LTC, 1 DOGE), whatever the quote says: with a quote that says 0, the limit itself is refused and one unit over it passes; the refusal names the least amount',
    e4b === '' && cfg.XSWAP_NETWORK_DUST?.btc === DUST.btc && cfg.XSWAP_NETWORK_DUST?.ltc === DUST.ltc && cfg.XSWAP_NETWORK_DUST?.doge === DUST.doge &&
      refused(atDust, { cls: xs.XSwapRefused, re: /^The least you can swap right now is 1\.00000001 DOGE\.$/ }), `${e4b} | ${said(atDust)}`)
  // A "swap at least" figure comes from a server. One worth more than the wallet's cap is no advice.
  const nickel = priceTable({ doge: 0.05 })
  const cantNow = { cls: xs.XSwapUnavailable, re: /^Dogecoin can['\u2019]t be swapped right now: the least the swap network would take is worth more than the \$500 this wallet allows per swap\. Nothing was sent; try again later\.$/ }
  const leastAtCap = thrown(() => xs.checkQuote({ ...base, ...small, prices: nickel, quote: quoteOf({ minIn: 1000000000000n }) }))
  const leastOverCap = thrown(() => xs.checkQuote({ ...base, ...small, prices: nickel, quote: quoteOf({ minIn: 1000000002000n }) }))
  const leastNoPrices = thrown(() => xs.checkQuote({ ...base, ...small, quote: quoteOf({ minIn: 1000000002000n }) }))
  const leastNoPrice = thrown(() => xs.checkQuote({ ...base, ...small, prices: priceTable({ btc: 47500 }), quote: quoteOf({ minIn: 1000000002000n }) }))
  const refundAtCap = thrown(() => xs.checkQuote({ ...base, prices: nickel, outboundFee: 50000000000n }))
  const refundOverCap = thrown(() => xs.checkQuote({ ...base, prices: nickel, outboundFee: 50000000100n }))
  const refundNoPrices = thrown(() => xs.checkQuote({ ...base, outboundFee: 50000000100n }))
  // Over the cap, the refund rule's figure is the wallet's own (twenty times the network's fee for a
  // return), so its words name that cause, never the swap network's least amount (audit 2026-12-16, core-1).
  const refundCantNow = { cls: xs.XSwapUnavailable, re: /^Dogecoin can['’]t be swapped right now: if a swap couldn['’]t finish, the swap network would keep about 500\.000001 DOGE of what it returns\. The wallet only swaps an amount this is at most 5% of, and that would be more than the \$500 it allows per swap\. Nothing was sent; try again later\.$/ }
  check('E4c a refusal never tells the user to swap an amount worth more than the $500 cap. With Dogecoin at $0.05: a least amount of 10,000 DOGE ($500.00) is passed on, and one of 10,000.00002 says the coin can\'t be swapped right now, as "try later"; the same for the "Swap at least" figure a dear refund gives, in words that name its own cause (what the network would keep of a return, and the wallet\'s 5% rule), never the network\'s least amount; without the wallet\'s price the words stand as they are',
    refused(leastAtCap, { cls: xs.XSwapRefused, re: /The least you can swap right now is 10000 DOGE\./ }) && refused(leastOverCap, cantNow) && refused(leastNoPrices, { cls: xs.XSwapRefused, re: /The least you can swap right now is 10000\.00002 DOGE\./ }) &&
      refused(leastNoPrice, { cls: xs.XSwapRefused, re: /The least you can swap right now is/ }) && refused(refundAtCap, { cls: xs.XSwapRefused, re: /Swap at least 10000 DOGE\./ }) && refused(refundOverCap, refundCantNow) && !cantNow.re.test(said(refundOverCap)) &&
      refused(refundNoPrices, { cls: xs.XSwapRefused, re: /Swap at least 10000\.00002 DOGE\./ }), [leastAtCap, leastOverCap, leastNoPrices, leastNoPrice, refundAtCap, refundOverCap, refundNoPrices].map(said).join(' | '))
  const e5 = report([yes({ outboundFee: 20000000000n }, 'a refund costing exactly 5%'), no({ outboundFee: 20000000001n }, 'a refund costing a unit over 5%'), no({ amount: 5841993358n }, '58 DOGE, whose refund would cost 5.1 DOGE (8.8%)')])
  check('E5 what a refund would cost may be at most 5% of the amount: a swap the network refunds must not come back mostly gone', e5 === '', e5)
  const e6 = report([yes({ quote: quoteOf({ expected: 1000000n, fees: feesOf(5246n, 44000n, 0n) }) }, 'costs of 4.7%'), no({ quote: quoteOf({ expected: 1000000n, fees: feesOf(5276n, 50000n, 0n) }) }, 'costs of 5.2%'),
    no({ amount: 2000000000n, outboundFee: 1n, quote: xs.readQuote(QUOTE('small but answered: 20 DOGE>BTC.BTC fee')) }, 'the recorded 20 DOGE quote, half of it costs')])
  check('E6 a quote whose costs take more than 5% is refused, the recorded small one included (the network quoted it all the same)', e6 === '', e6)
  // the Kailah fee the network says it takes is the 0.5% the screen discloses
  const tiny = (affiliate) => ({ amount: 200000000n, outboundFee: 1n, quote: quoteOf({ expected: 2000n, minIn: 1n, dust: 0n, fees: feesOf(affiliate, 40n, 0n) }) })
  const e7 = report([yes({ quote: quoteOf({ fees: feesOf(2078n, 989n, 820n) }) }, '30 units over (1.5% of the fee)'), yes({ quote: quoteOf({ fees: feesOf(2018n, 989n, 820n) }) }, '30 units under'),
    no({ quote: quoteOf({ fees: feesOf(2108n, 989n, 820n) }) }, '60 units over (2.9%)'), no({ quote: quoteOf({ fees: feesOf(1988n, 989n, 820n) }) }, '60 units under'),
    no({ quote: quoteOf({ fees: feesOf(4096n, 989n, 820n) }) }, 'twice the fee'), no({ quote: xs.readQuote(QUOTE('DOGE.DOGE>BTC.BTC')) }, 'the recorded quote without the fee'),
    no({ quote: quoteOf({ fees: feesOf(0n, 989n, 820n) }) }, 'no fee at all'), yes(tiny(10n), 'a fee of 10 where 10.25 is due'), yes(tiny(12n), 'a fee of 12 (within 2 units)'), yes(tiny(9n), 'a fee of 9'),
    no(tiny(14n), 'a fee of 14 where 10.27 is due'), no(tiny(7n), 'a fee of 7 where 10.2 is due')])
  check('E7 the fee in the quote must be 0.5% of what is paid out plus the payout\'s own cost plus the fee, within 2% of the fee or 2 units: more, less, none or double refuses', e7 === '', e7)
  const e7b = report([no({ quote: quoteOf({ fees: feesOf(2048n, 989n, 820n, 3856n) }) }, 'a total one under its parts'), no({ quote: quoteOf({ fees: feesOf(2048n, 989n, 820n, 3858n) }) }, 'a total one over its parts')])
  check('E7b ...and a total that is not the sum of its three costs refuses', e7b === '', e7b)
  const passes = (rec, name) => {
    const from = rec.ask.from_asset.split('.')[0].toLowerCase()
    const e = thrown(() => xs.checkQuote({ from, amount: BigInt(rec.ask.amount), quote: xs.readQuote(rec.body), fee: FEE, outboundFee: BigInt(entry(F.inbound.liquify, NET_CHAIN[from]).outbound_fee), now: (rec.body.expiry - 300) * 1000 }))
    return e === null ? null : `${name}: ${said(e)}`
  }
  const others = [...['LTC.LTC>BTC.BTC fee', 'BTC.BTC>LTC.LTC fee', 'DOGE.DOGE>TRON.USDT fee', 'BTC.BTC>TRON.USDT fee'].map((name) => passes(F.quotes[name], name)),
    ...Object.entries(F.quotesOnePiece).map(([name, rec]) => passes(rec, `one piece: ${name}`))]
  check('E8 the other four recorded quotes with the fee that the network would have run in one piece, and the five recorded as one piece, pass every limit as they are, at the amounts asked', others.length === 9 && report(others) === '', report(others))
  // what stands in for a one-piece quote in this suite, and what does not
  const oneRecs = Object.entries(F.quotesOnePiece)
  const asOne = oneRecs.filter(([, r]) => r.ask.streaming_interval !== '1' || r.ask.streaming_quantity !== '1' || r.body.streaming_swap_blocks !== 0 || 'streaming_swap_seconds' in r.body ||
    (r.ask.destination !== undefined && !new RegExp(`^=:[A-Za-z.]+:${r.ask.destination}:0/1/1:t:50$`).test(r.body.memo))).map(([k]) => k)
  const standIns = ['DOGE.DOGE>BTC.BTC fee', 'LTC.LTC>BTC.BTC fee', 'BTC.BTC>LTC.LTC fee', 'DOGE.DOGE>TRON.USDT fee', 'BTC.BTC>TRON.USDT fee', 'DOGE.DOGE>BTC.BTC', 'small but answered: 20 DOGE>BTC.BTC fee']
  const notOne = standIns.filter((k) => F.quotes[k].ask.streaming_quantity !== '0' || F.quotes[k].body.max_streaming_quantity !== 1 || F.quotes[k].body.streaming_swap_blocks !== 0)
  const sol4 = QUOTE('BTC.BTC>SOL.SOL fee, no destination')
  const sol1 = ONE_PIECE('BTC.BTC>SOL.SOL fee, no destination')
  const sol1b = ONE_PIECE('BTC.BTC>SOL.SOL fee, no destination, second operator')
  check('E8b the five quotes recorded as one piece were asked with quantity 1 and answered for one piece (no blocks of waiting, and the network\'s own text ends "/1/1"); the seven older ones this suite lets stand in for a one-piece quote were answered "one piece, no waiting" by the network itself; the older quote from Bitcoin to SOL was for four pieces over three blocks and stands in for nothing: asked for one piece, the same swap costs 57 hundredths of a percent in price against 21 and expects less',
    oneRecs.length === 5 && asOne.length === 0 && notOne.length === 0 && sol4.max_streaming_quantity === 4 && sol4.streaming_swap_blocks === 3 && sol1.streaming_swap_blocks === 0 && sol1.fees.slippage_bps === 57 && sol4.fees.slippage_bps === 21 &&
      BigInt(sol1.expected_amount_out) < BigInt(sol4.expected_amount_out) && sol1.expected_amount_out === '310136701', `${asOne.join()} | ${notOne.join()}`)
  check('E8c the two operators, asked the same one-piece question a second apart, gave the same figures', F.quotesOnePiece['BTC.BTC>SOL.SOL fee, no destination'].server === 'Liquify' && F.quotesOnePiece['BTC.BTC>SOL.SOL fee, no destination, second operator'].server === 'Keplr' &&
    sol1.expected_amount_out === sol1b.expected_amount_out && JSON.stringify(sol1.fees) === JSON.stringify(sol1b.fees))
  const e9 = report([yes({ now: (1796769671 - 61) * 1000 }, '61 s before the quote ends'), no({ now: (1796769671 - 59) * 1000 }, '59 s before it ends'), no({ now: (1796769671 + 1) * 1000 }, 'after it ended'), no({ now: (1796769671 + 86400) * 1000 }, 'a day later')])
  check('E9 a quote is used only up to a minute before it ends', e9 === '', e9)

  // the fee name's record
  const height = F.lastblock[0].thorchain
  const lease = (o) => ({ ...copy(F.feeName), ...o })
  const both = (first, second = first) => [first, second]
  const HOLD = /^Swaps are on hold: the wallet can['\u2019]t confirm its fee record on the swap network\. Nothing was sent\.$/
  const REACH = /Couldn['\u2019]t reach the swap network/
  const READ = /couldn['\u2019]t read/
  const nameIs = (records, heights, fee, want) => refused(thrown(() => xs.checkFeeName(records, heights, fee)), want)
  const onHold = (records, heights = both(height), fee = FEE) => nameIs(records, heights, fee, { cls: xs.XSwapUnavailable, re: HOLD })
  const nameOk = (records, heights = both(height), fee = FEE) => thrown(() => xs.checkFeeName(records, heights, fee)) === null
  const failing = (table) => Object.entries(table).filter(([, f]) => f() !== true).map(([label]) => label).join(' | ')
  const thorOf = (seed) => thorpub('thor', bytes(seed, 20))
  const paysOther = thorOf('another address on the swap network')
  const alias = (chain, address) => ({ chain, address })
  check('E10 the fee name\'s record as recorded (one address on the swap network\'s own chain, no payout coin, an owner), given by both operators at the recorded height, passes; and the fee a test passes names that owner and that address, neither of them the other',
    nameOk(both(copy(F.feeName))) && FEE.owner === F.feeName.owner && FEE.pays === F.feeName.aliases[0].address && FEE.owner !== FEE.pays && F.feeName.aliases.length === 1 && F.feeName.preferred_asset === '.' &&
      /^thor1[02-9ac-hj-np-z]{38}$/.test(FEE.owner) && /^thor1[02-9ac-hj-np-z]{38}$/.test(FEE.pays), said(thrown(() => xs.checkFeeName(both(copy(F.feeName)), both(height), FEE))))
  const NOT_ON_WORDS = { cls: xs.XSwapRefused, re: /aren['\u2019]t switched on/ }
  const e10a = failing({
    'no name': () => nameIs(both(F.feeName), both(height), { ...FEE, name: '' }, NOT_ON_WORDS),
    'no owner': () => nameIs(both(F.feeName), both(height), { ...FEE, owner: '' }, NOT_ON_WORDS),
    'no address the name pays': () => nameIs(both(F.feeName), both(height), { ...FEE, pays: '' }, NOT_ON_WORDS),
    'an owner that is no address of the swap network\'s': () => nameIs(both(lease({ owner: VEC.btc })), both(height), { ...FEE, owner: VEC.btc }, NOT_ON_WORDS),
    'an owner in capitals': () => nameIs(both(lease({ owner: FEE.owner.toUpperCase() })), both(height), { ...FEE, owner: FEE.owner.toUpperCase() }, NOT_ON_WORDS),
    'a paid address with a letter changed (its checksum fails)': () => nameIs(both(F.feeName), both(height), { ...FEE, pays: `${FEE.pays.slice(0, -1)}${FEE.pays.endsWith('q') ? 'p' : 'q'}` }, NOT_ON_WORDS),
    'a payout coin with no address for it': () => nameIs(both(F.feeName), both(height), { ...FEE, asset: 'ETH.USDC-0XA0B86991C6218B36C1D19D4A2E9EB0CE3606EB48' }, NOT_ON_WORDS),
    'an address for a payout coin that isn\'t named': () => nameIs(both(F.feeName), both(height), { ...FEE, assetPays: VEC.evm }, NOT_ON_WORDS),
    'a payout coin that is no coin\'s name': () => nameIs(both(F.feeName), both(height), { ...FEE, asset: 'usdc', assetPays: VEC.evm }, NOT_ON_WORDS),
    'a payout address with a space in it': () => nameIs(both(F.feeName), both(height), { ...FEE, asset: 'BTC.BTC', assetPays: `${VEC.btc} ` }, NOT_ON_WORDS),
    'the old two-part fee': () => nameIs(both(F.feeName), both(height), { name: 't', bps: 50 }, NOT_ON_WORDS),
  })
  check('E10a rule 0, the wallet\'s own side: without a name, the owner it must have and the address it must pay (each an address of the swap network\'s own chain, checksum and all), or with half a payout coin, there is nothing to hold a record to, and the feature reads as switched off', e10a === '', e10a)
  const unreached = { cls: xs.XSwapUnavailable, re: REACH }
  const e10b = failing({
    'no record from the second operator': () => nameIs([copy(F.feeName), null], both(height), FEE, unreached),
    'no record from the first': () => nameIs([null, copy(F.feeName)], both(height), FEE, unreached),
    'no record from either': () => nameIs([null, null], both(height), FEE, unreached),
    'a record never asked for (undefined)': () => nameIs([copy(F.feeName), undefined], both(height), FEE, unreached),
    'no height from the second operator': () => nameIs(both(F.feeName), [height, null], FEE, unreached),
    'no height from the first': () => nameIs(both(F.feeName), [null, height], FEE, unreached),
    'one operator\'s answers only': () => nameIs([copy(F.feeName)], [height], FEE, unreached),
    'three answers for two operators': () => nameIs([F.feeName, F.feeName, F.feeName], [height, height, height], FEE, unreached),
    'a record where the list of records should be': () => nameIs(copy(F.feeName), both(height), FEE, unreached),
    'a height where the list of heights should be': () => nameIs(both(F.feeName), height, FEE, unreached),
  })
  check('E10b rule 1: BOTH operators must have answered both questions. One that gave no record or no height is "couldn\'t reach the swap network", never "on hold": nothing is known about the name', e10b === '', e10b)
  const unreadable = { cls: xs.XSwapUnavailable, re: READ }
  const e10c = failing({
    'a height that is no number': () => nameIs(both(F.feeName), [height, Number.NaN], FEE, unreadable),
    'a height as text': () => nameIs(both(F.feeName), [String(height), height], FEE, unreadable),
    'a height of 0': () => nameIs(both(F.feeName), [height, 0], FEE, unreadable),
    'a negative height': () => nameIs(both(F.feeName), [-height, height], FEE, unreadable),
    'a height and a half': () => nameIs(both(F.feeName), [height, height + 0.5], FEE, unreadable),
    'a height past what a number holds exactly': () => nameIs(both(F.feeName), [height, 2 ** 53], FEE, unreadable),
  })
  const edge = both(lease({ expire_block_height: height + 100801 }))
  check('E10c rule 2: each height must be a height, or the answer is unreadable; and the HIGHER of the two is the one the lease is held to, whichever operator gave it: a lease good by the lower height alone is refused',
    e10c === '' && nameOk(edge, [height, height]) && onHold(edge, [height, height + 1]) && onHold(edge, [height + 1, height]) && nameOk(edge, [height - 500, height]) && nameOk(edge, [height, height - 500]) &&
      onHold(both(copy(F.feeName)), [height, F.feeName.expire_block_height]), e10c)
  const e10d = failing({
    'the first operator\'s record is of another name': () => onHold([lease({ name: 'tt' }), copy(F.feeName)]),
    'the second operator\'s record is of another name': () => onHold([copy(F.feeName), lease({ name: 'tt' })]),
    'a record with no name': () => onHold([copy(F.feeName), lease({ name: undefined })]),
    'another owner, says the first operator': () => onHold([lease({ owner: paysOther }), copy(F.feeName)]),
    'another owner, says the second': () => onHold([copy(F.feeName), lease({ owner: paysOther })]),
    'the owner is the address the name pays (not the owner pinned)': () => onHold(both(lease({ owner: FEE.pays }))),
    'the owner in capitals': () => onHold([copy(F.feeName), lease({ owner: FEE.owner.toUpperCase() })]),
    'no owner': () => onHold([copy(F.feeName), lease({ owner: undefined })]),
    'an empty owner': () => onHold([lease({ owner: '' }), copy(F.feeName)]),
    'the name pays another address on the swap network': () => onHold([copy(F.feeName), lease({ aliases: [alias('THOR', paysOther)] })]),
    'the name pays the OWNER\'s address (the owner field says nothing about where the fee goes)': () => onHold(both(lease({ aliases: [alias('THOR', FEE.owner)] }))),
    'no address on the swap network\'s own chain': () => onHold([lease({ aliases: [alias('ETH', VEC.evm)] }), copy(F.feeName)]),
    'two addresses on it, the right one first': () => onHold([copy(F.feeName), lease({ aliases: [alias('THOR', FEE.pays), alias('THOR', paysOther)] })]),
    'two addresses on it, the right one twice': () => onHold([copy(F.feeName), lease({ aliases: [alias('THOR', FEE.pays), alias('THOR', FEE.pays)] })]),
    'no addresses': () => onHold([lease({ aliases: [] }), copy(F.feeName)]),
    'no list of addresses': () => onHold([copy(F.feeName), lease({ aliases: undefined })]),
    'addresses that are not a list': () => onHold([copy(F.feeName), lease({ aliases: { THOR: FEE.pays } })]),
    'an address entry that is no entry': () => onHold([copy(F.feeName), lease({ aliases: [alias('THOR', FEE.pays), 'THOR'] })]),
    'an address entry with no address': () => onHold([lease({ aliases: [alias('THOR', FEE.pays), { chain: 'BTC' }] }), copy(F.feeName)]),
    'a payout coin has appeared (the fee would go to its address instead)': () => onHold([copy(F.feeName), lease({ preferred_asset: 'ETH.USDC-0XA0B86991C6218B36C1D19D4A2E9EB0CE3606EB48', aliases: [alias('THOR', FEE.pays), alias('ETH', VEC.evm)] })]),
    'a payout coin, though no address is listed for it': () => onHold([lease({ preferred_asset: 'BTC.BTC' }), copy(F.feeName)]),
    'no word on a payout coin': () => onHold([copy(F.feeName), lease({ preferred_asset: undefined })]),
    'no end to the lease': () => onHold([copy(F.feeName), lease({ expire_block_height: undefined })]),
    'an end that is no height': () => onHold([lease({ expire_block_height: 'never' }), copy(F.feeName)]),
    'an end and a half': () => onHold([copy(F.feeName), lease({ expire_block_height: height + 200000.5 })]),
    'a line of text for a record': () => onHold([copy(F.feeName), 'not found']),
    'a list for a record': () => onHold([[copy(F.feeName)], copy(F.feeName)]),
    'a record with nothing in it (how "no such name" reaches this check)': () => onHold([copy(F.feeName), {}]),
  })
  check(`E10d rule 3: EVERY operator's record must be the name's, owned by the owner pinned, paying exactly one address on the swap network's own chain (the one pinned), with no payout coin, and with an end that reads. ${28} ways one record alone can differ, each "on hold" in the words "Swaps are on hold: the wallet can't confirm its fee record on the swap network. Nothing was sent."`, e10d === '', e10d)
  check('E10e ...while what may differ does: the name in capitals, an end written as text of digits, a payout coin shown as nothing at all, another alias on some other chain, and the figures the network keeps beside the record',
    nameOk([lease({ name: 'T' }), copy(F.feeName)]) && nameOk([copy(F.feeName), lease({ expire_block_height: String(F.feeName.expire_block_height) })]) && nameOk([lease({ preferred_asset: '' }), copy(F.feeName)]) &&
      nameOk([copy(F.feeName), lease({ aliases: [alias('BTC', VEC.btc), alias('THOR', FEE.pays)] })]) && nameOk([lease({ affiliate_collector_rune: '123456789', preferred_asset_swap_threshold_rune: '5' }), copy(F.feeName)]))
  const e10f = failing({
    'both leases end exactly 100,800 blocks on': () => onHold(both(lease({ expire_block_height: height + 100800 }))),
    'one block more is enough': () => nameOk(both(lease({ expire_block_height: height + 100801 }))),
    'the first operator\'s record ends sooner': () => onHold([lease({ expire_block_height: height + 100800 }), copy(F.feeName)]),
    'the second operator\'s record ends sooner': () => onHold([copy(F.feeName), lease({ expire_block_height: height + 100800 })]),
    'the lease ended': () => onHold(both(lease({ expire_block_height: height - 1 }))),
    'an end written as text, too soon': () => onHold([copy(F.feeName), lease({ expire_block_height: String(height + 100800) })]),
  })
  check('E10f rule 4: the record that runs out FIRST must still run more than 100,800 blocks (about a week) past the higher height: a name that lapses makes the network return every swap, less its cost', e10f === '', e10f)
  // A name that is paid in a coin of its choice: the fee goes to the address listed for that coin's chain.
  const WITH = F.feeNameWithPayoutCoin
  const coin = WITH.preferred_asset
  const coinChain = coin.split('.')[0]
  const coinPays = WITH.aliases.find((a) => a.chain === coinChain).address
  const FEE_COIN = { name: WITH.name, bps: 50, owner: WITH.owner, pays: WITH.aliases.find((a) => a.chain === 'THOR').address, asset: coin, assetPays: coinPays }
  const withCoin = (o) => ({ ...copy(WITH), ...o })
  const coinHold = (records, fee = FEE_COIN) => onHold(records, both(height), fee)
  const e10g = failing({
    'the record as recorded passes': () => nameOk(both(copy(WITH)), both(height), FEE_COIN),
    'the wallet\'s copy of a 0x address may be in other capitals': () => nameOk(both(copy(WITH)), both(height), { ...FEE_COIN, assetPays: coinPays.toLowerCase() }) && nameOk(both(copy(WITH)), both(height), { ...FEE_COIN, assetPays: `0x${coinPays.slice(2).toUpperCase()}` }),
    'held to a fee with NO payout coin, the same record is on hold': () => coinHold(both(copy(WITH)), { ...FEE_COIN, asset: '', assetPays: '' }),
    'the payout coin was cleared': () => coinHold([copy(WITH), withCoin({ preferred_asset: '.' })]),
    'the payout coin is another': () => coinHold([withCoin({ preferred_asset: 'BTC.BTC' }), copy(WITH)]),
    'the payout coin in small letters': () => coinHold([copy(WITH), withCoin({ preferred_asset: coin.toLowerCase() })]),
    'the coin\'s address is another': () => coinHold([copy(WITH), withCoin({ aliases: WITH.aliases.map((a) => (a.chain === coinChain ? alias(coinChain, VEC.evm) : a)) })]),
    'the coin\'s chain has no address': () => coinHold([withCoin({ aliases: WITH.aliases.filter((a) => a.chain !== coinChain) }), copy(WITH)]),
    'the coin\'s chain has two addresses': () => coinHold([copy(WITH), withCoin({ aliases: [...WITH.aliases, alias(coinChain, VEC.evm)] })]),
    'the wallet expects another address for the coin': () => coinHold(both(copy(WITH)), { ...FEE_COIN, assetPays: VEC.evm }),
    'the address on the swap network\'s own chain is another': () => coinHold([copy(WITH), withCoin({ aliases: WITH.aliases.map((a) => (a.chain === 'THOR' ? alias('THOR', paysOther) : a)) })]),
    'the owner is another': () => coinHold([withCoin({ owner: paysOther }), copy(WITH)]),
    'an address that is not a 0x one is compared as written: paid in Bitcoin, the same address in capitals is another address': () => {
      const inBtc = (address) => ({ ...copy(F.feeName), preferred_asset: 'BTC.BTC', aliases: [...copy(F.feeName.aliases), alias('BTC', address)] })
      const feeBtc = { ...FEE, asset: 'BTC.BTC', assetPays: VEC.btc }
      return nameOk(both(inBtc(VEC.btc)), both(height), feeBtc) && onHold([inBtc(VEC.btc), inBtc(VEC.btc.toUpperCase())], both(height), feeBtc)
    },
  })
  check(`E10g the other way a name can be paid, in a coin of its choice (the stranger's record as recorded: ${coin.split('-')[0]}, with an address on ${coinChain}): the record must name exactly that coin and list exactly one address on its chain, the one the wallet expects, beside everything else; ${13} cases`,
    e10g === '' && coinPays !== undefined && VEC.evm.toLowerCase() !== coinPays.toLowerCase(), e10g)
  // what the network really answers for a name it doesn't hold, and for one that ran out
  const stub = { ...copy(F.feeNameLapsed), name: 't' }
  const unknownBody = JSON.parse(F.feeNameUnknown.text)
  check('E10h a name that ran out, as the network really answers it (HTTP 200: a record with no owner, no end and no addresses), is "on hold" from either operator; and the network\'s real answer for a name it has no record of is HTTP 400 with code 3 and "THORName doesn\'t exist" (H4b serves it)',
    onHold([copy(F.feeName), stub]) && onHold([stub, copy(F.feeName)]) && onHold(both(stub)) && F.feeNameLapsed.aliases === null && !('owner' in F.feeNameLapsed) && !('expire_block_height' in F.feeNameLapsed) &&
      F.feeNameUnknown.status === 400 && unknownBody.code === 3 && /THORName doesn't exist/.test(unknownBody.message))

  // the miner fee rate
  const rates = [['btc', 5n, 4n, 5n], ['btc', 2n, 4n, 4n], ['btc', 1n, 4n, 3n], ['btc', 1n, 3n, 3n], ['btc', 400n, 2000n, 1000n], ['btc', 500n, 100n, 500n], ['btc', 2000n, 1n, 1000n], ['btc', 10n, 10n, 10n],
    ['ltc', 1n, 36n, 3n], ['ltc', 20n, 36n, 36n], ['ltc', 50n, 36n, 50n], ['doge', 2000n, 750000n, 2000n], ['doge', 2000n, 1n, 2000n]]
  const offRate = rates.filter(([from, ours, network, wantRate]) => xs.swapFeeRate(from, ours, network) !== wantRate).map(([from, ours, network, wantRate]) => `${from} ${ours}/${network}: ${xs.swapFeeRate(from, ours, network)}, not ${wantRate}`)
  check('E11 the miner fee rate on Bitcoin and Litecoin is the higher of the wallet\'s own and the network\'s, never over three times the wallet\'s own nor over 1000; on Dogecoin it is the wallet\'s own (the network\'s figure there is 375 times it)', offRate.length === 0, offRate.join(' | '))

  // the wallet's own prices
  const view = (o) => ({ from: 'doge', to: asset('btc'), amount: 400000000000n, minimum: ok.minimum, expected: 406578n, prices: priceTable({ doge: 0.0487, btc: 47500 }), ...o })
  const fair = xs.checkPrices(view({}))
  check('E12 by the wallet\'s own prices 4,000 DOGE at $0.0487 are worth $194.80 and the 0.00406578 BTC expected $193.12: 0.86% apart, no warning',
    fair.inUsdMicro === 194800000n && fair.outUsdMicro === micro(406578n, 47500) && fair.gapBps >= 85 && fair.gapBps <= 87 && fair.warn === false, big(fair))
  const usd = xs.checkPrices(view({ to: asset('tron-usdt'), minimum: 18883115318n, expected: 19073853857n, prices: priceTable({ doge: 0.0487, 'tron-usdt': 1 }) }))
  check('E12b amounts from the network are in hundred-millionths whatever the coin: 190.73853857 dollars on TRON are worth $190.74, not a hundred times that', usd.outUsdMicro === 190738538n && usd.gapBps >= 207 && usd.gapBps <= 210 && usd.warn === false, big(usd))
  const worse = xs.checkPrices(view({ prices: priceTable({ doge: 0.0487, btc: 46235 }) }))
  const nearly = xs.checkPrices(view({ prices: priceTable({ doge: 0.0487, btc: 46720 }) }))
  const better = xs.checkPrices(view({ prices: priceTable({ doge: 0.0487, btc: 49000 }) }))
  check('E13 a quote 3.5% worse than the wallet\'s prices warns and still goes on; 2.5% worse, or 2.3% better than the prices, does not warn',
    worse.warn === true && worse.gapBps >= 345 && worse.gapBps <= 355 && nearly.warn === false && nearly.gapBps >= 245 && nearly.gapBps <= 255 && better.warn === false && better.gapBps <= -220 && better.gapBps >= -235, big([worse, nearly, better]))
  const floorHeld = thrown(() => xs.checkPrices(view({ prices: priceTable({ doge: 0.0487, btc: 44000 }) })))
  const floorBroke = thrown(() => xs.checkPrices(view({ prices: priceTable({ doge: 0.0487, btc: 42000 }) })))
  check('E14 a minimum worth less than 90% of what is sent is refused (86.8% here); at 90.9% it is only a warning',
    floorHeld === null && xs.checkPrices(view({ prices: priceTable({ doge: 0.0487, btc: 44000 }) })).warn === true && refused(floorBroke, { cls: xs.XSwapRefused }), `${said(floorHeld)} | ${said(floorBroke)}`)
  const lowMin = thrown(() => xs.checkPrices(view({ minimum: 300000n })))
  check('E14b ...and it is the MINIMUM that is held to 90%, not the amount expected: a fair quote with a minimum set at 73% refuses', refused(lowMin), said(lowMin))
  const underCeiling = thrown(() => xs.checkPrices(view({ prices: priceTable({ doge: 0.0487, btc: 50300 }) })))
  const overCeiling = thrown(() => xs.checkPrices(view({ prices: priceTable({ doge: 0.0487, btc: 50320 }) })))
  const twice = thrown(() => xs.checkPrices(view({ prices: priceTable({ doge: 0.0487, btc: 95000 }) })))
  check('E14c a quote worth more than 105% of what is sent, by the wallet\'s own prices, is refused with both figures ($204.59 for $194.80): the limit is written from the quote, and one that high could not be met, so the coins would come back less a fee. At 104.98% the swap goes on; at twice the market it is refused too',
    underCeiling === null && refused(overCeiling, { cls: xs.XSwapRefused, re: /\$204\.59 for the \$194\.80 you['\u2019]d send.*more than 105%/ }) && refused(twice, { cls: xs.XSwapRefused, re: /more than 105%/ }), `${said(underCeiling)} | ${said(overCeiling)}`)
  const capWords = (price) => said(thrown(() => xs.checkPrices(view({ prices: priceTable({ doge: price, btc: 47500 * (price / 0.0487) }) }))))
  check('E14d over the cap, the refusal says what the swap is worth rounded UP to the cent: $500.004 reads "$500.01" (never "about $500.00" beside "most is $500"), $500.496 reads "$500.50", $500.04 reads "$500.04"',
    /\$500 for now\. This would be about \$500\.01\.$/.test(capWords(0.125001)) && /about \$500\.50\.$/.test(capWords(0.125124)) && /about \$500\.04\.$/.test(capWords(0.12501)) &&
      thrown(() => xs.checkPrices(view({ prices: priceTable({ doge: 0.125, btc: 121920 }) }))) === null, [capWords(0.125001), capWords(0.125124), capWords(0.12501)].join(' | '))
  const sym = { in: asset('doge').priceSymbol, out: asset('btc').priceSymbol }
  const noPrice = { 'no price for the coin sent': { [sym.out]: 47500 }, 'no price for the coin wanted': { [sym.in]: 0.0487 }, 'no prices': {}, 'a price of 0 for the coin sent': { [sym.in]: 0, [sym.out]: 47500 },
    'a price of 0 for the coin wanted': { [sym.in]: 0.0487, [sym.out]: 0 }, 'a price that is no number': { [sym.in]: Number.NaN, [sym.out]: 47500 }, 'a negative price': { [sym.in]: 0.0487, [sym.out]: -47500 },
    'an endless price': { [sym.in]: Number.POSITIVE_INFINITY, [sym.out]: 47500 } }
  const priced = Object.entries(noPrice).filter(([, p]) => !refused(thrown(() => xs.checkPrices(view({ prices: p }))))).map(([label]) => label)
  check(`E15 without a real price for both coins there is no swap: ${Object.keys(noPrice).length} such tables refuse (a price of 0 would make any minimum look fair)`, priced.length === 0, priced.join(', '))
  plainWords('E16')
})

console.log('--- F. progress is read by rule ---')
const S = (name) => F.statuses[name]
await group('F', async () => {
  const state = (name, rec = S(name).rec, answer = S(name).answer) => xs.readStatus(answer, rec)
  const out = (name, memoStart) => S(name).answer.out_txs.find((o) => o.memo.startsWith(memoStart) && !/^0+$/.test(o.id)).id
  const same = (a, b) => typeof a === 'string' && a.toLowerCase() === b.toLowerCase()
  check('F1 an id the network has never seen reads as "not known" (nothing), and so does an empty answer', xs.readStatus(F.statuses.unknown.answer, S('paid btc>ltc').rec) === null && xs.readStatus({}, S('paid btc>ltc').rec) === null)
  const paid = ['paid btc>ltc', 'paid ltc>btc', 'paid doge>btc', 'paid ltc>doge, no fee'].map((n) => [n, state(n)])
  const paidOff = paid.filter(([n, r]) => r?.state !== 'paid' || !same(r.outId, out(n, 'OUT:')) || r.refundId !== undefined).map(([n, r]) => `${n}: ${big(r)}`)
  check('F2 the four recorded swaps that were paid read as paid, each with the id of its payout: on three the fee\'s own transfer is listed FIRST (an id of zeros on the swap network\'s chain), and it is never taken for the payout',
    paidOff.length === 0 && S('paid btc>ltc').answer.out_txs[0].chain === 'THOR' && /^0{64}$/.test(S('paid btc>ltc').answer.out_txs[0].id) && S('paid ltc>doge, no fee').answer.out_txs.length === 1, paidOff.join(' | '))
  const refunds = ['refunded btc', 'refunded ltc', 'refunded doge'].map((n) => [n, state(n)])
  const refundOff = refunds.filter(([n, r]) => r?.state !== 'refunded' || !same(r.refundId, out(n, 'REFUND:')) || r.outId !== undefined).map(([n, r]) => `${n}: ${big(r)}`)
  check('F3 the three recorded refunds read as refunded, each with the id of the refund and no payout', refundOff.length === 0, refundOff.join(' | '))
  const part = state('part btc')
  check('F4 the swap that was part paid and part refunded reads as both, with both ids', part?.state === 'part' && same(part.outId, out('part btc', 'OUT:')) && same(part.refundId, out('part btc', 'REFUND:')), big(part))
  const waiting = ['paying btc>tron', 'paying, nothing out', 'paying, fee out only', 'waiting long'].map((n) => [n, state(n)])
  check('F5 a payout that is planned and not out yet reads as "paying": with nothing out, with only the fee\'s transfer out, with two of them out, and after 43,409 blocks on a halted network (it is waiting, not lost)',
    waiting.every(([, r]) => r?.state === 'paying' && r.outId === undefined && r.refundId === undefined), waiting.map(([n, r]) => `${n}: ${r?.state}`).join(', '))
  check('F6 a swap still running reads as "swapping", and one the network finished with nothing planned and nothing out as "none"', state('swapping')?.state === 'swapping' && state('none')?.state === 'none', `${state('swapping')?.state}, ${state('none')?.state}`)

  // by rule, on one paid answer taken apart
  const rec = S('paid btc>ltc').rec
  const A = () => copy(S('paid btc>ltc').answer)
  const edit = (fn) => { const a = A(); fn(a); return xs.readStatus(a, rec) }
  const payoutId = out('paid btc>ltc', 'OUT:')
  check('F7 the same answer with its two transfers in the other order reads the same: the payout is found by chain, address and note, never by position',
    edit((a) => a.out_txs.reverse())?.state === 'paid' && same(edit((a) => a.out_txs.reverse()).outId, payoutId) && edit((a) => a.planned_out_txs.reverse())?.state === 'paid')
  check('F8 ids and notes compare without regard to letter case: the network writes ids in capitals, the wallet keeps them small',
    rec.txid === rec.txid.toLowerCase() && A().tx.id === rec.txid.toUpperCase() && edit((a) => { for (const o of a.out_txs) o.memo = o.memo.toLowerCase() })?.state === 'paid' &&
      xs.readStatus(A(), { ...rec, txid: rec.txid.toUpperCase() })?.state === 'paid')
  const stay = {
    'a payout to another address': (a) => { a.out_txs[1].to_address = stranger(LTC, 11) },
    'a payout whose note names another swap': (a) => { a.out_txs[1].memo = `OUT:${txidOf('another swap').toUpperCase()}` },
    'a payout with no note': (a) => { a.out_txs[1].memo = '' },
    'a payout on another network': (a) => { a.out_txs[1].chain = 'BCH' },
    'our payout, and beside it a transfer that is not ours': (a) => { a.planned_out_txs.push({ chain: 'BTC', to_address: stranger(BTC, 12), coin: { asset: 'BTC.BTC', amount: '5000' }, refund: false }); a.out_txs.push({ ...a.out_txs[1], id: txidOf('a stray transfer').toUpperCase(), chain: 'BTC', to_address: stranger(BTC, 12) }) },
    'only the fee\'s transfer out': (a) => { a.out_txs = a.out_txs.slice(0, 1) },
    'nothing out': (a) => { delete a.out_txs },
    'the payout listed with an id of zeros': (a) => { a.out_txs[1].id = '0'.repeat(64) },
  }
  const finished = Object.entries(stay).filter(([, fn]) => edit(fn)?.state !== 'paying').map(([label, fn]) => `${label}: ${edit(fn)?.state}`)
  check(`F9 a transfer that is not ours never finishes a swap: ${Object.keys(stay).length} such answers all read as still "paying"`, finished.length === 0, finished.join(' | '))
  const stages = {
    'seen, still counting confirmations': [(a) => { a.stages.inbound_finalised.completed = false; delete a.planned_out_txs; delete a.out_txs; a.stages.swap_status.pending = false; a.stages.swap_finalised.completed = false }, 'seen'],
    'seen, with the later stages left out': [(a) => { a.stages = { inbound_observed: { final_count: 1, completed: true } }; delete a.planned_out_txs; delete a.out_txs }, 'seen'],
    'paid in every other way, with the "finalised" stage left out': [(a) => { delete a.stages.inbound_finalised }, 'seen'],
    'observed, with no transaction block yet': [(a) => { delete a.tx; a.stages = { inbound_observed: { final_count: 1, completed: true } }; delete a.planned_out_txs; delete a.out_txs }, 'seen'],
    'swapping': [(a) => { a.stages.swap_status.pending = true; a.stages.swap_finalised.completed = false; delete a.planned_out_txs; delete a.out_txs; delete a.stages.outbound_delay; delete a.stages.outbound_signed }, 'swapping'],
    'finalised, nothing else to say yet': [(a) => { a.stages.swap_finalised.completed = false; delete a.planned_out_txs; delete a.out_txs; delete a.stages.outbound_delay; delete a.stages.outbound_signed }, 'seen'],
    'finalised, with the swap stages left out': [(a) => { delete a.stages.swap_status; delete a.stages.swap_finalised; delete a.planned_out_txs; delete a.out_txs; delete a.stages.outbound_delay; delete a.stages.outbound_signed }, 'seen'],
    'finished with nothing planned and nothing out': [(a) => { delete a.planned_out_txs; delete a.out_txs; delete a.stages.outbound_delay; delete a.stages.outbound_signed }, 'none'],
  }
  const misread = Object.entries(stages).filter(([, [fn, want]]) => edit(fn)?.state !== want).map(([label, [fn, want]]) => `${label}: ${edit(fn)?.state ?? 'not known'}, not ${want}`)
  check(`F10 the stages in order, and a stage left out means "not reached": ${Object.keys(stages).length} answers each read as their stage (a missing "finished" is never read as finished)`, misread.length === 0, misread.join(' | '))
  const refundOnly = edit((a) => { a.planned_out_txs = [{ chain: 'BTC', to_address: rec.refundAddress, coin: { asset: 'BTC.BTC', amount: '57000' }, refund: true }]; a.out_txs = [{ id: txidOf('a refund').toUpperCase(), chain: 'BTC', from_address: a.tx.to_address, to_address: rec.refundAddress, coins: [{ asset: 'BTC.BTC', amount: '57000' }], gas: [], memo: `REFUND:${a.tx.id}` }] })
  check('F11 a refund is known by its note, "REFUND:" and our id, sent back to the address we sent from', refundOnly?.state === 'refunded' && same(refundOnly.refundId, txidOf('a refund')) && refundOnly.outId === undefined, big(refundOnly))
  const notOurRefund = (() => { const a = copy(S('refunded btc').answer); a.out_txs[0].memo = `REFUND:${txidOf('another swap').toUpperCase()}`; return xs.readStatus(a, S('refunded btc').rec) })()
  check('F11b ...and a refund whose note names another swap is not ours: the swap stays "paying"', notOurRefund?.state === 'paying', big(notOurRefund))
  const both = edit((a) => { a.planned_out_txs.push({ chain: 'BTC', to_address: rec.refundAddress, coin: { asset: 'BTC.BTC', amount: '9000' }, refund: true }); a.out_txs.push({ id: txidOf('a part refund').toUpperCase(), chain: 'BTC', from_address: a.tx.to_address, to_address: rec.refundAddress, coins: [{ asset: 'BTC.BTC', amount: '9000' }], gas: [], memo: `REFUND:${a.tx.id}` }) })
  const halfOut = edit((a) => { a.planned_out_txs.push({ chain: 'BTC', to_address: rec.refundAddress, coin: { asset: 'BTC.BTC', amount: '9000' }, refund: true }) })
  check('F12 both endings together read as part paid, part refunded; with the refund planned and not out yet it is still "paying" (fewer out than planned)', both?.state === 'part' && same(both.outId, payoutId) && same(both.refundId, txidOf('a part refund')) && halfOut?.state === 'paying', `${big(both)} | ${halfOut?.state}`)
  // a payout to a 0x address: the same address in any letter case
  const evmRec = { from: 'btc', to: 'bnb', txid: rec.txid, toAddress: VEC.evm, refundAddress: rec.refundAddress }
  const asWritten = xs.readStatus((() => { const a = A(); a.planned_out_txs[0] = { chain: 'BSC', to_address: VEC.evm, coin: { asset: 'BSC.BNB', amount: '1000000' }, refund: false }; a.out_txs[1] = { ...a.out_txs[1], id: txidOf('a bnb payout').toUpperCase(), chain: 'BSC', to_address: VEC.evm }; return a })(), evmRec)
  const lowered = xs.readStatus((() => { const a = A(); a.planned_out_txs[0] = { chain: 'BSC', to_address: VEC.evm.toLowerCase(), coin: { asset: 'BSC.BNB', amount: '1000000' }, refund: false }; a.out_txs[1] = { ...a.out_txs[1], id: txidOf('a bnb payout').toUpperCase(), chain: 'BSC', to_address: VEC.evm.toLowerCase() }; return a })(), evmRec)
  check('F13 a payout to our 0x address counts however the network spells it: a 0x address is the same address in small letters', asWritten?.state === 'paid' && lowered?.state === 'paid', `${asWritten?.state}, ${lowered?.state}`)
  const odd = ['<script>alert(1)</script>', `${'A'.repeat(31)}`, `${payoutId.slice(0, 60)}\u202eabc`, `${payoutId} ${payoutId}`, 'x'.repeat(200)]
  const kept = odd.map((id) => edit((a) => { a.out_txs[1].id = id })).filter((r) => r !== null && (r.outId !== undefined && !/^[0-9A-Za-z]{32,100}$/.test(r.outId)))
  check('F14 an id is kept only if it looks like one: markup, a direction override, spaces or 200 characters never come back as a payout id', kept.length === 0, big(kept))
  const all = Object.keys(F.statuses).filter((n) => S(n).rec !== null).map((n) => [n, thrown(() => state(n))]).filter(([, e]) => e !== null)
  check(`F15 none of the ${Object.keys(F.statuses).length - 1} recorded answers about a real swap stops the reader`, all.length === 0, all.map(([n, e]) => `${n}: ${said(e)}`).join(' | '))
})

console.log('--- G. the record of swaps ---')
const KEY = 'kailah.sec.xswaps'
const VAULT_OF = { btc: entry(F.inbound.liquify, 'BTC').address, ltc: entry(F.inbound.liquify, 'LTC').address, doge: entry(F.inbound.liquify, 'DOGE').address }
// a row a wallet would hold: from one of the recorded swaps, or made up. Its instruction carries the
// limit, a higher figure than the least payout the row keeps as `minimum` (section E).
const rowOf = (o = {}) => ({
  from: 'btc', txid: txidOf('row'), ts: clock, amount: 400000n, to: 'ltc', toAddress: VEC.ltc, expected: 533487198n, minimum: 528152326n,
  memo: `=:l:${VEC.ltc}:530813491/1/1:t:50`, vault: VAULT_OF.btc, refundAddress: deriveAt(BTC, 0, 1).address, state: 'sent', ...o,
})
const rowFor = (name, o = {}) => {
  const r = S(name).rec
  const text = SHORT[r.to] ?? `${asset(r.to).pool.slice(0, asset(r.to).pool.indexOf('-') + 1)}${asset(r.to).pool.slice(-6)}`
  return rowOf({ from: r.from, txid: r.txid, to: r.to, toAddress: r.toAddress, refundAddress: r.refundAddress, vault: VAULT_OF[r.from], memo: `=:${text}:${r.toAddress}:995/1/1:t:50`, expected: 1000n, minimum: 990n, ...o })
}
const freshStore = async (mnemonic = MN) => {
  sec.clearSecureStore()
  store.clear()
  await sec.unlockSecureStore(mnemonic)
}
const relock = async (mnemonic = MN) => {
  sec.lockSecureStore()
  await sec.unlockSecureStore(mnemonic)
}
const quiet = async (p) => { try { await p } catch { /* a refusal is an answer too */ } }
await group('G1', async () => {
  await freshStore()
  const src = readFileSync('src/lib/securestore.ts', 'utf8')
  check('G1 the secure store knows the name "xswaps": erase walks that list, so a record it didn\'t know would outlive the wallet', /const KNOWN_NAMES = \[[^\]]*'xswaps'[^\]]*\]/.test(src))
  check('G2 a state is finished when it is paid, refunded, part, none or lost, and not before',
    ['paid', 'refunded', 'part', 'none', 'lost'].every((s) => xlog.xswapFinished(s) === true) && ['sent', 'seen', 'swapping', 'paying'].every((s) => xlog.xswapFinished(s) === false) && xlog.XSWAP_KEEP === 100)
  const a = rowOf()
  const rev0 = xlog.xswapsRevision()
  let told = 0
  const off = xlog.onXSwapsChange(() => told++)
  xlog.recordXSwap(a, sec.storeSession())
  await settle()
  const toldOnce = told
  off()
  const blob = store.get(KEY) ?? ''
  check('G3 at rest it is ciphertext: no id, address, instruction or coin in the clear', blob !== '' && !blob.includes(a.txid) && !blob.includes(VEC.ltc) && !blob.includes(a.vault) && !blob.includes(a.refundAddress) && !/"state"|"memo"|"txid"/.test(blob), blob.slice(0, 24))
  const got = xlog.findXSwap('btc', a.txid)
  check('G4 the row comes back as it went in, amounts as whole numbers, and the screens are told of the change',
    got !== undefined && got.amount === 400000n && got.expected === 533487198n && got.minimum === 528152326n && got.memo === a.memo && got.vault === a.vault && got.refundAddress === a.refundAddress && got.toAddress === VEC.ltc &&
      got.to === 'ltc' && got.state === 'sent' && got.ts === clock && toldOnce >= 1 && xlog.xswapsRevision() !== rev0 && await xlog.xswapsStored() === true, big(got))
  const stored = sec.secureGet('xswaps')
  check('G4b what is stored is { v: 1, list } with the three amounts as strings of digits (JSON has no whole numbers that large)',
    stored?.v === 1 && Array.isArray(stored.list) && stored.list.length === 1 && stored.list[0].amount === '400000' && stored.list[0].expected === '533487198' && stored.list[0].minimum === '528152326', JSON.stringify(stored).slice(0, 160))
  check('G5 the swap network\'s address is not an address the wallet has paid: a record never reaches the send log', !sentToAddresses('btc').includes(a.vault) && sentToAddresses('btc').length === 0)
  sec.lockSecureStore()
  check('G6 locked: only the ciphertext remains, and the record reads as empty', store.get(KEY) === blob && xlog.xswaps().length === 0 && xlog.findXSwap('btc', a.txid) === undefined && xlog.unfinishedXSwaps().length === 0)
  await sec.unlockSecureStore(OTHER_MN)
  check('G7 another wallet on the same device can\'t read it', xlog.xswaps().length === 0)
  await relock()
  check('G8 unlocked again with its own phrase: the row is back', xlog.xswaps().length === 1 && xlog.findXSwap('btc', a.txid)?.amount === 400000n && xlog.xswapsFor('btc').length === 1 && xlog.xswapsFor('ltc').length === 0 && xlog.unfinishedXSwaps().length === 1)
  store.set(KEY, `${blob.slice(0, -6)}AAAAAA`)
  await relock()
  check('G9 a tampered blob fails its authentication and reads as no record', xlog.xswaps().length === 0)

  // every row is checked on the way back in
  const ok = { ...stored.list[0] }
  const other = (label) => ({ ...ok, txid: txidOf(label) })
  const cases = {
    'an id in capitals': { ...ok, txid: txidOf('g caps').toUpperCase() },
    'an id one character short': { ...ok, txid: txidOf('g short').slice(1) },
    'a coin the wallet can\'t swap from': { ...other('g from'), from: 'bch' },
    'a destination that is no coin of ours': { ...other('g to'), to: 'xrp' },
    'a state nobody defined': { ...other('g state'), state: 'done' },
    'an instruction that doesn\'t start "=:"': { ...other('g memo1'), memo: `SWAP:l:${VEC.ltc}` },
    'an instruction of 81 characters': { ...other('g memo2'), memo: `=:${'x'.repeat(79)}` },
    'an instruction with a right-to-left override': { ...other('g memo3'), memo: `=:l:\u202e${VEC.ltc}:1/1/1:t:50` },
    'an empty instruction': { ...other('g memo4'), memo: '' },
    'a Litecoin address as the Bitcoin address paid': { ...other('g vault'), vault: VAULT_OF.ltc },
    'a refund address of another network': { ...other('g refund'), refundAddress: VEC.doge },
    'a receiving address that isn\'t one for the coin': { ...other('g dest'), toAddress: VEC.tron },
    'an amount with a decimal point': { ...other('g amount1'), amount: '4000.5' },
    'a negative amount': { ...other('g amount2'), amount: '-400000' },
    'an amount in words': { ...other('g amount3'), amount: 'lots' },
    'no minimum': { ...other('g min'), minimum: undefined },
    'a refund id that is no id': { ...other('g refundid'), state: 'refunded', refundId: 'not-an-id' },
    'a payout id with markup in it': { ...other('g outid'), state: 'paid', outId: `<b>${'a'.repeat(40)}</b>` },
    'no time': { ...other('g ts'), ts: 'yesterday' },
    'a second row with the same coin and id': { ...ok, amount: '1' },
  }
  sec.secureSet('xswaps', { v: 1, list: [ok, ...Object.values(cases), null, 'x', 7, []] })
  const kept = xlog.xswaps()
  check(`G10 ${Object.keys(cases).length} kinds of bad row are dropped on reading, and the good one beside them is kept as it was`,
    kept.length === 1 && kept[0].txid === ok.txid && kept[0].amount === 400000n, kept.map((r) => `${r.txid.slice(0, 6)} ${r.state} ${r.amount}`).join())
  const shapes = [null, 'xswaps', 7, [], { v: 1 }, { v: 1, list: 'x' }, { list: [ok] }]
  check('G11 a blob of the wrong shape reads as no record (a list a newer version wrote is another matter: it is shown and never written, check-xswaplog G1 to G6)', shapes.every((v) => { sec.secureSet('xswaps', v); return xlog.xswaps().length === 0 && xlog.unfinishedXSwaps().length === 0 }))
  const invalid = { 'a bad id': { txid: 'abc' }, 'an instruction that isn\'t one': { memo: 'hello' }, 'an address paid that is on another network': { vault: VAULT_OF.doge }, 'a refund address that isn\'t one': { refundAddress: 'bc1qnope' },
    'a receiving address for another coin': { toAddress: VEC.btc }, 'a coin nobody swaps from': { from: 'eth' }, 'a state nobody defined': { state: 'finished' } }
  sec.secureSet('xswaps', { v: 1, list: [] })
  const session = sec.storeSession()
  const written = Object.entries(invalid).filter(([label, o]) => !(thrown(() => xlog.recordXSwap(rowOf({ txid: txidOf(`g invalid ${label}`), ...o }), session)) instanceof Error)).map(([label]) => label)
  check(`G12 a row that would not read back is not written: ${Object.keys(invalid).length} such rows are refused, and none is in the record`, written.length === 0 && xlog.xswaps().length === 0, `${written.join(', ')}; ${xlog.xswaps().length} rows`)
  xlog.recordXSwap(rowOf({ txid: txidOf('g after off') }), session)
  await pause(60)
  check('G12b a screen that stopped listening is told nothing more', toldOnce >= 1 && told === toldOnce && xlog.findXSwap('btc', txidOf('g after off')) !== undefined, `told ${toldOnce} times while listening, ${told - toldOnce} after`)
})
await group('G2', async () => {
  await freshStore()
  const session = sec.storeSession()
  const a = rowOf({ txid: txidOf('g a') })
  xlog.recordXSwap(a, session)
  await settle()
  const step = async (patch) => { await quiet(xlog.updateXSwap('btc', a.txid, patch, session)); return xlog.findXSwap('btc', a.txid) }
  const s1 = (await step({ state: 'swapping' })).state
  const s2 = (await step({ state: 'seen' })).state
  const s3 = (await step({ state: 'sent' })).state
  const s4 = (await step({ state: 'paying' })).state
  check('G13 a state only moves forward: sent, swapping, then an answer saying "seen" or "sent" again changes nothing, then paying', s1 === 'swapping' && s2 === 'swapping' && s3 === 'swapping' && s4 === 'paying', [s1, s2, s3, s4].join())
  const payout = txidOf('g payout')
  const done = await step({ state: 'paid', outId: payout })
  const after = []
  for (const patch of [{ state: 'refunded', refundId: txidOf('g late refund') }, { state: 'paying' }, { state: 'lost' }, { state: 'part', outId: txidOf('g other'), refundId: txidOf('g late refund') }, { state: 'paid', outId: txidOf('g other') }]) after.push(await step(patch))
  check('G14 a row that ended in a payout never changes: paid stays paid, with the payout id it finished with, whatever is said later', done.state === 'paid' && done.outId === payout && after.every((r) => r.state === 'paid' && r.outId === payout && r.refundId === undefined), big(after.map((r) => [r.state, r.outId?.slice(0, 6), r.refundId])))
  const b = rowOf({ txid: txidOf('g b') })
  xlog.recordXSwap(b, session)
  await quiet(xlog.updateXSwap('btc', b.txid, { state: 'seen', amount: 1n, memo: '=:b:x:1/1/1:x:50', vault: stranger(BTC, 20), toAddress: stranger(LTC, 21), minimum: 1n, refundAddress: stranger(BTC, 22), expected: 1n }, session))
  const again = thrown(() => xlog.recordXSwap({ ...b, amount: 1n, minimum: 1n, memo: `=:l:${stranger(LTC, 21)}:1/1/1:t:50`, toAddress: stranger(LTC, 21), vault: stranger(BTC, 20) }, session))
  await pause(60)
  const kept = xlog.findXSwap('btc', b.txid)
  check('G15 nothing that was signed can be rewritten: an update carrying another amount, instruction, address or minimum changes the state only, and recording the same swap again with other figures leaves the first',
    kept.state === 'seen' && kept.amount === b.amount && kept.memo === b.memo && kept.vault === b.vault && kept.toAddress === b.toAddress && kept.minimum === b.minimum && kept.refundAddress === b.refundAddress && kept.expected === b.expected &&
      xlog.xswaps().filter((r) => r.txid === b.txid).length === 1, `${big(kept)} | ${said(again)}`)
  const c = rowOf({ txid: txidOf('g c'), from: 'doge', vault: VAULT_OF.doge, refundAddress: deriveAt(DOGE, 0, 1).address, to: 'btc', toAddress: VEC.btc, memo: D_MEMO, ts: clock + 5 })
  xlog.recordXSwap(c, session)
  check('G16 the record lists newest first, by coin, by id, and what is unfinished',
    xlog.xswaps()[0].txid === c.txid && xlog.xswapsFor('doge').map((r) => r.txid).join() === c.txid && xlog.xswapsFor('btc').length === 2 && xlog.findXSwap('doge', c.txid)?.from === 'doge' &&
      xlog.findXSwap('btc', c.txid) === undefined && xlog.unfinishedXSwaps().map((r) => r.txid).sort().join() === [b.txid, c.txid].sort().join())
  await quiet(xlog.dropXSwap('doge', c.txid, session))
  await pause(60)
  await relock()
  check('G17 a dropped row is gone, from storage too, and the others are still there after a lock', xlog.findXSwap('doge', c.txid) === undefined && xlog.xswaps().length === 2 && xlog.findXSwap('btc', a.txid)?.state === 'paid' && xlog.findXSwap('btc', a.txid).outId === payout)
  const later = sec.storeSession()
  await quiet(xlog.updateXSwap('btc', b.txid, { state: 'paid', outId: '<img src=x>' }, later))
  await quiet(xlog.updateXSwap('btc', b.txid, { state: 'refunded', refundId: 'zz' }, later))
  const guarded = xlog.findXSwap('btc', b.txid)
  check('G17b an id that doesn\'t look like one is never stored, whatever the answer it came in', guarded.outId === undefined && guarded.refundId === undefined && xlog.xswaps().filter((r) => r.txid === b.txid).length === 1, big(guarded))
})
await group('G3', async () => {
  // work started under one unlock must write nothing under the next
  await freshStore()
  const old = sec.storeSession()
  const a = rowOf({ txid: txidOf('g late a') })
  xlog.recordXSwap(a, old)
  await settle()
  await relock()
  const late = thrown(() => xlog.recordXSwap(rowOf({ txid: txidOf('g late b') }), old))
  await quiet(xlog.updateXSwap('btc', a.txid, { state: 'seen' }, old))
  await quiet(xlog.dropXSwap('btc', a.txid, old))
  await pause(60)
  check('G18 after a lock and unlock, work that began before it writes nothing: recording throws, an update and a removal change nothing',
    late instanceof Error && xlog.findXSwap('btc', txidOf('g late b')) === undefined && xlog.findXSwap('btc', a.txid)?.state === 'sent' && xlog.xswaps().length === 1, said(late))
  // ...even when the lock comes while the write is on its way
  const now = sec.storeSession()
  const racing = xlog.updateXSwap('btc', a.txid, { state: 'seen' }, now)
  sec.clearSecureStore()
  store.clear()
  await sec.unlockSecureStore(OTHER_MN)
  await quiet(racing)
  await pause(120)
  check('G19 an update caught by an erase leaves nothing behind: the next wallet finds no record of the last one\'s swaps, in memory or in storage', xlog.xswaps().length === 0 && !store.has(KEY))
  await freshStore()
  const before = sec.storeSession()
  const waitingRow = rowOf({ txid: txidOf('g late c') })
  xlog.recordXSwap(waitingRow, before)
  await settle()
  const racingToo = xlog.updateXSwap('btc', waitingRow.txid, { state: 'seen' }, before)
  sec.lockSecureStore()
  await sec.unlockSecureStore(MN)
  await quiet(racingToo)
  await pause(120)
  check('G19b ...and one caught by a lock and unlock of the same wallet changes nothing: the row is there again, as it was', xlog.findXSwap('btc', waitingRow.txid)?.state === 'sent', `${xlog.findXSwap('btc', waitingRow.txid)?.state}`)

  // another window of the wallet records a swap; this one must build on it, not over it
  await freshStore()
  const session = sec.storeSession()
  const mine = rowOf({ txid: txidOf('g window a1') })
  xlog.recordXSwap(mine, session)
  await settle()
  const windowB = await import('../src/lib/securestore.ts?window=xswap-b')
  await windowB.unlockSecureStore(MN)
  const theirs = { ...windowB.secureGet('xswaps').list[0], txid: txidOf('g window b'), state: 'seen' }
  windowB.secureSet('xswaps', { v: 1, list: [...windowB.secureGet('xswaps').list, theirs] })
  await pause(80)
  const unseen = xlog.findXSwap('btc', theirs.txid) === undefined
  await quiet(xlog.updateXSwap('btc', mine.txid, { state: 'swapping' }, session))
  await pause(120)
  xlog.recordXSwap(rowOf({ txid: txidOf('g window a2') }), session)
  await pause(120)
  await relock()
  const ids = xlog.xswaps().map((r) => r.txid).sort().join()
  check('G20 a row another window wrote survives this window\'s next update, though this window had not seen it (an update reads the store again first), and so does the record made after it',
    unseen && ids === [mine.txid, theirs.txid, txidOf('g window a2')].sort().join() && xlog.findXSwap('btc', theirs.txid)?.state === 'seen' && xlog.findXSwap('btc', mine.txid)?.state === 'swapping', `${xlog.xswaps().length} rows`)
  const s = sec.storeSession()
  await windowB.refreshSecure('xswaps')
  windowB.secureSet('xswaps', { v: 1, list: [...windowB.secureGet('xswaps').list, { ...theirs, txid: txidOf('g window b2') }] })
  await pause(80)
  await xlog.syncXSwaps()
  check('G20b ...and syncXSwaps picks up the other window\'s rows before the screens ask', xlog.findXSwap('btc', txidOf('g window b2')) !== undefined && sec.storeSession() === s)
  windowB.lockSecureStore()
  const lib = existsSync('src/lib/xswaplog.ts') ? readFileSync('src/lib/xswaplog.ts', 'utf8') : ''
  sec.lockSecureStore()
  const none = xlog.xswaps().length
  await sec.unlockSecureStore(MN)
  check('G21 the parsed record hangs off the store\'s own object (a WeakMap) and nowhere in the module, so a lock or an erase drops it', /\bnew WeakMap\b/.test(lib) && !/^(?:let|var)\s+(?:cache|rows|list|parsed)\b/m.test(lib) && none === 0 && xlog.xswaps().length === 4, `${none} while locked, ${xlog.xswaps().length} after`)

  // the browser refuses the write
  await freshStore()
  const realSet = globalThis.localStorage.setItem
  globalThis.localStorage.setItem = (k, v) => { if (k === KEY) throw new Error('QuotaExceededError'); store.set(k, String(v)) }
  xlog.recordXSwap(rowOf({ txid: txidOf('g quota') }), sec.storeSession())
  const storedNo = await xlog.xswapsStored()
  globalThis.localStorage.setItem = realSet
  xlog.recordXSwap(rowOf({ txid: txidOf('g quota 2') }), sec.storeSession())
  const storedYes = await xlog.xswapsStored()
  check('G22 a write the browser refused is known as that, and the next one that goes through clears it', storedNo === false && storedYes === true && store.has(KEY), `${storedNo}, ${storedYes}`)
})
await group('G4', async () => {
  await freshStore()
  const session = sec.storeSession()
  xlog.recordXSwap(rowOf({ txid: txidOf('g shape') }), session)
  const shape = { ...sec.secureGet('xswaps').list[0] }
  const KEEP = xlog.XSWAP_KEEP
  const finished = Array.from({ length: KEEP + 5 }, (_, i) => ({ ...shape, txid: txidOf(`g done ${i}`), ts: T0 - 100_000 + i, state: ['paid', 'refunded', 'none', 'lost'][i % 4], ...(i % 4 === 0 && { outId: txidOf(`g out ${i}`) }), ...(i % 4 === 1 && { refundId: txidOf(`g ref ${i}`) }), ...(i % 4 >= 2 && { final: true }) }))
  const waiting = Array.from({ length: 8 }, (_, i) => ({ ...shape, txid: txidOf(`g waiting ${i}`), ts: T0 - 900_000 + i, state: ['sent', 'seen', 'swapping', 'paying'][i % 4] }))
  sec.secureSet('xswaps', { v: 1, list: [...waiting, ...finished] })
  xlog.recordXSwap(rowOf({ txid: txidOf('g newest') }), session)
  await pause(150)
  await relock()
  const rows = xlog.xswaps()
  const open = rows.filter((r) => !xlog.xswapFinished(r.state))
  const closed = rows.filter((r) => xlog.xswapFinished(r.state))
  const newest = finished.slice(-closed.length).map((r) => r.txid).sort().join()
  check(`G23 pruning never drops an unfinished swap, however old (all 9 are kept, though older than ${KEEP + 5} finished ones), and keeps the newest finished rows up to ${KEEP}`,
    open.length === 9 && waiting.every((w) => rows.some((r) => r.txid === w.txid)) && closed.length <= KEEP && closed.length >= KEEP - 9 && closed.map((r) => r.txid).sort().join() === newest &&
      !rows.some((r) => r.txid === finished[0].txid), `${open.length} unfinished, ${closed.length} finished`)
  check('G23b ...newest first', rows.every((r, i) => i === 0 || rows[i - 1].ts >= r.ts))
  const had = store.has(KEY)
  sec.clearSecureStore()
  check('G24 erase removes kailah.sec.xswaps with the rest', had && !store.has(KEY) && xlog.xswaps().length === 0 && [...store.keys()].filter((k) => k.startsWith('kailah.sec.')).length === 0)
})

console.log('--- H. the whole path, over a fake network ---')
// Each operator's server answers from `world`; a case changes what it needs.
// Anything else asked of the network is written down and fails the suite.
const SERVERS = (cfg.XSWAP_SERVERS ?? []).map((s) => s.base)
const COINBASE = 'https://api.coinbase.com/v2/prices/'
const asked = []
const unexpected = []
let world
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const refusal = (r) => new Response(r.text, { status: r.status })
const silent = () => { throw new TypeError('Load failed') }
const FULL = { B: 'BTC.BTC', L: 'LTC.LTC', D: 'DOGE.DOGE', E: 'ETH.ETH', F: 'BASE.ETH', S: 'BSC.BNB', O: 'SOL.SOL', TR: 'TRON.TRX' }
const poolName = (a) => { const t = String(a).toUpperCase(); return (FULL[t] ?? t).split('-')[0] }
// A quote for a question asked for ONE piece, and for no other: a question
// that leaves the number of pieces to the network is written down and fails
// the suite. The answer is a quote recorded for a swap the network itself
// said it would run in one piece (E8b), or, for Bitcoin to SOL, the quote
// recorded as one piece; the older four-piece one is never served.
const onePieceOf = (rec) => rec !== undefined && (rec.ask.streaming_quantity === '1' || (rec.body.max_streaming_quantity === 1 && rec.body.streaming_swap_blocks === 0))
function quoteFor(params, nowMs) {
  const pair = `${poolName(params.from_asset)}>${poolName(params.to_asset)}`
  const withFee = params.affiliate !== undefined
  if (params.streaming_interval !== '1' || params.streaming_quantity !== '1') {
    unexpected.push(`a quote asked for ${params.streaming_quantity} pieces at interval ${params.streaming_interval}, not for one piece`)
    return new Response('not a one-piece question', { status: 500 })
  }
  if (/>(?:ETH|BASE)\./.test(pair)) return refusal(F.quotes['halted: BTC.BTC>ETH.ETH fee'])
  const name = `${pair}${withFee ? ' fee' : ''}`
  const rec = [F.quotes[name], F.quotes[`${name}, no destination`], F.quotesOnePiece[name], F.quotesOnePiece[`${name}, no destination`]].find(onePieceOf)
  if (rec === undefined) { unexpected.push(`no recorded one-piece quote for ${pair}`); return new Response('no such quote', { status: 500 }) }
  const body = { ...copy(rec.body), expiry: Math.floor(nowMs / 1000) + 600 }
  delete body.memo
  // the network's own text for a one-piece question, as recorded: a limit of 0, then "/1/1"
  if (params.destination !== undefined) body.memo = `=:${String(rec.body.memo ?? `=:${params.to_asset}`).split(':')[1]}:${params.destination}:0/1/1${withFee ? `:${params.affiliate}:${params.affiliate_bps}` : ''}`
  return json(body)
}
// What an operator answers when asked about a block it hasn't reached yet
// (HTTP 500, the same from both, 2026-12-09): to the wallet, no answer.
const NOT_YET = () => new Response('{"code":2,"message":"cannot query with height in the future; please provide a valid height: invalid height"}', { status: 500 })
const newWorld = () => ({
  vaults: [copy(F.vaults.liquify), copy(F.vaults.keplr)],
  inbound: [copy(F.inbound.liquify), copy(F.inbound.keplr)],
  // inboundAt[server][height]: that operator's address list as of ONE block: a list, or a
  // function of how many times it has now been asked for that block. A block not written
  // here is one the operator hasn't reached.
  inboundAt: [{}, {}],
  pools: [copy(F.pools), copy(F.pools)],
  feeName: [copy(F.feeName), copy(F.feeName)],
  lastblock: [copy(F.lastblock), copy(F.lastblock)],
  mimir: [copy(F.mimir.liquify), copy(F.mimir.keplr)],
  // called as each question arrives (kind, server): a case moves the clock with it
  onAsk: null,
  statuses: {},
  prices: priceTable(PRICES),
  // the price service takes the request and never answers
  pricesHang: false,
  down: [false, false],
  // over[server][kind]: a function giving a Response (or throwing) in place of the usual answer
  over: [{}, {}],
})
function serve(i, rest, init) {
  const [path, query = ''] = rest.split('?')
  const params = Object.fromEntries(new URLSearchParams(query))
  // the address list as of one block is a question of its own: 'inbound' counts only the list as of now
  const kind = path === '/thorchain/vaults/asgard' ? 'vaults' : path === '/thorchain/inbound_addresses' ? ('height' in params ? 'inboundAt' : 'inbound') : path === '/thorchain/pools' ? 'pools' : path === '/thorchain/quote/swap' ? 'quote'
    : path === '/thorchain/mimir' ? 'mimir' : path.startsWith('/thorchain/thorname/') ? 'feeName' : path.startsWith('/thorchain/lastblock') ? 'lastblock' : path.startsWith('/thorchain/tx/status/') ? 'status' : null
  if (kind === null || (kind !== 'quote' && kind !== 'inboundAt' && query !== '')) { unexpected.push(`${SERVERS[i]}${rest}`); return new Response('not found', { status: 404 }) }
  const tail = decodeURIComponent(path.slice(path.lastIndexOf('/') + 1))
  asked.push({ server: i, kind, params, tail, at: clock })
  world.onAsk?.(kind, i)
  if (world.down[i]) return silent()
  if (world.over[i][kind] !== undefined) return world.over[i][kind](params, tail, init)
  if (kind === 'quote') return quoteFor(params, clock)
  if (kind === 'status') return json(world.statuses[tail.toLowerCase()] ?? F.statuses.unknown.answer)
  if (kind === 'inboundAt') {
    const known = world.inboundAt[i][params.height]
    if (known === undefined) return NOT_YET()
    return typeof known === 'function' ? known(asked.filter((r) => r.server === i && r.kind === 'inboundAt' && r.params.height === params.height).length) : json(known)
  }
  // the network's own answer for a name it has no record of, as recorded
  if (kind === 'feeName' && tail !== world.feeName[i].name) return refusal(F.feeNameUnknown)
  return json(world[kind][i])
}
const requests = []
globalThis.fetch = async (url, init) => {
  const u = String(url)
  requests.push({ url: u, method: init?.method ?? 'GET', headers: init?.headers, body: init?.body, signal: init?.signal })
  if (u.startsWith(COINBASE)) {
    if (world.pricesHang) return new Promise(() => undefined)
    const symbol = u.slice(COINBASE.length).split('-')[0]
    return world.prices[symbol] === undefined ? new Response('not found', { status: 404 }) : json({ data: { amount: String(world.prices[symbol]), base: symbol, currency: 'USD' } })
  }
  for (const [i, base] of SERVERS.entries()) if (u.startsWith(`${base}/`)) return serve(i, u.slice(base.length), init)
  unexpected.push(u)
  throw new Error(`unexpected request ${u}`)
}
const count = (kind, server) => asked.filter((r) => r.kind === kind && (server === undefined || r.server === server)).length
// A fresh moment: later than any price the wallet still remembers, an empty
// store, a network answering as recorded.
const fresh = async () => {
  clock += 5 * MINUTE
  world = newWorld()
  asked.length = 0
  await freshStore()
}
const H_WALLET = {
  btc: () => walletOf(BTC, [20000n, 300000n, 250000n], 0x10),
  ltc: () => walletOf(LTC, [10000000n, 400000000n, 300000000n], 0x20),
  doge: () => walletOf(DOGE, [10000000000n, 300000000000n, 250000000000n], 0x30),
}
const H_ASK = {
  'doge>btc': { from: 'doge', to: 'btc', amount: 400000000000n, own: 2000n },
  'ltc>btc': { from: 'ltc', to: 'btc', amount: 550000000n, own: 20n },
  'btc>ltc': { from: 'btc', to: 'ltc', amount: 400000n, own: 5n },
  'btc>tron-usdt': { from: 'btc', to: 'tron-usdt', amount: 400000n, own: 5n },
  'doge>tron-usdt': { from: 'doge', to: 'tron-usdt', amount: 400000000000n, own: 2000n },
}
const prepare = (pair, o = {}) => {
  const a = H_ASK[pair]
  const w = H_WALLET[a.from]()
  const session = sec.storeSession()
  // the swap form's gate, taken where startPrepare takes it: before its in-flight check and the scan
  return ledgerGate('utxo', CHAIN_OF[a.from].id, 'seed').then((gate) =>
    xs.prepareXSwap({ chain: CHAIN_OF[a.from], to: asset(a.to), toAddress: DEST[a.to], amount: a.amount, utxos: w.utxos, keyFor: w.keyFor, ownFeeRate: a.own, fee: FEE, session, gate, ...o }))
}
// the coin's own data service as sendXSwap is handed it: `fn` takes the bytes, `seen` says whether it shows a transaction
const client = (fn, seen = async () => false) => ({ broadcast: fn, txSeen: seen })
// The deadline each request is handed is written down as the wallet asks for
// it (AbortSignal.timeout's argument, passed on as it is), so H2 can hold it
// to 15 s: the shortcut below would let any longer one through.
const deadlinesAsked = []
const realTimeout = AbortSignal.timeout
AbortSignal.timeout = function timeout(ms) {
  deadlinesAsked.push(ms)
  return realTimeout.call(AbortSignal, ms)
}
// The wallet's 15-second waits pass in 40 ms while `fn` runs, and only they:
// a deadline can then be seen to end a request without the suite waiting for
// it. `fn`'s outcome is raced against three real seconds, so a wait that
// never ends shows as 'still waiting' and not as a suite that hangs. Every
// wait asked for meanwhile is written down, as asked, in `waitsAsked` (from
// the start of each call): any wait of 15 s or more passes in 40 ms, so what
// was asked for is how H8d and H9d tell that the deadline is 15 s. With
// `held`, none of them passes before that promise resolves, however long the
// machine takes.
const realSetTimeout = globalThis.setTimeout
const waitsAsked = []
const withQuickDeadlines = async (fn, held = Promise.resolve()) => {
  waitsAsked.length = 0
  globalThis.setTimeout = (run, ms, ...rest) => {
    waitsAsked.push(ms)
    return ms >= 15_000 ? realSetTimeout(() => void held.then(() => run(...rest)), 40) : realSetTimeout(run, ms, ...rest)
  }
  try {
    return await Promise.race([fn().then((v) => v, (e) => e), new Promise((r) => realSetTimeout(() => r('still waiting'), 3000))])
  } finally {
    globalThis.setTimeout = realSetTimeout
  }
}
// The wallet's 1.5-second waits for an operator to reach a block pass at once
// while `fn` runs, and are counted; every other timer runs as it is. So no
// case sleeps for real, and a wait that should not happen shows in the count.
const withQuickWaits = async (fn) => {
  let waits = 0
  globalThis.setTimeout = (run, ms, ...rest) => {
    if (ms !== 1500) return realSetTimeout(run, ms, ...rest)
    waits++
    return realSetTimeout(run, 0, ...rest)
  }
  try {
    const result = await fn().then((v) => v, (e) => e)
    return { result, waits }
  } finally {
    globalThis.setTimeout = realSetTimeout
  }
}
// a request that is taken and never answered, until its own deadline ends it (as a browser's does)
const neverAnswers = (_params, _tail, init) => new Promise((_resolve, reject) => { init?.signal?.addEventListener('abort', () => reject(new Error('timed out'))) })
const REFUSES = 'mempool.space: sendrawtransaction RPC error: {"code":-26,"message":"min relay fee not met"}'
const NO_ANSWER = 'mempool.space broadcast failed (HTTP 502)'
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const pendingLib = await import('../src/lib/pending.ts')
const PENDING = 'kailah.sec.pending'
// Another window of the wallet: a second copy of the store on the same storage, with its own memory.
const otherWindow = await import('../src/lib/securestore.ts?window=xswap-other')
const asOther = async (fn) => {
  await otherWindow.unlockSecureStore(MN)
  try {
    return await fn(otherWindow)
  } finally {
    otherWindow.lockSecureStore()
  }
}
// The stored list, rewritten as another window (or another version of the wallet) would write it.
const rewriteList = async (edit) => {
  await sec.securePersisted('xswaps')
  await asOther(async (o) => {
    await o.refreshSecure('xswaps')
    o.secureSet('xswaps', edit(copy(o.secureGet('xswaps') ?? { v: 1, list: [] })))
    await o.securePersisted('xswaps')
  })
}
// One round of the status check. A round that stops is an answer too: it comes back as the error.
const poll = async (seen = async () => false) => {
  try {
    return await xs.pollXSwaps({ txSeen: seen, now: () => clock }, sec.storeSession())
  } catch (e) {
    return e
  }
}
const quietRound = (r) => r !== null && typeof r === 'object' && Array.isArray(r.changed) && r.changed.length === 0
// The caller's part, as the status check asks for it: a round, then nothing until the time the
// round named, up to `until`. Gives every row that changed on the way, in order.
const follow = async (until, seen) => {
  const changed = []
  for (;;) {
    const r = await poll(seen)
    if (r === null || typeof r !== 'object' || !Array.isArray(r.changed)) throw r instanceof Error ? r : new Error('a round gave no answer')
    changed.push(...r.changed)
    if (r.next === null || clock + r.next > until) break
    clock += r.next
  }
  clock = until
  return changed
}
// The coin's own data service as a case wants it to answer (a value, an Error to throw, or a
// function of how often it has been asked), and a list of what it was asked and when.
const service = (answer) => {
  const asks = []
  const fn = async (from, txid) => {
    asks.push({ from, txid, at: clock })
    const a = typeof answer === 'function' ? answer(asks.length) : answer
    if (a instanceof Error) throw a
    return a
  }
  fn.asks = asks
  return fn
}
const UNKNOWN = F.statuses.unknown.answer
// A status as the swap network gives one, for a swap of this suite's own making (the recorded
// answers are about other transactions): one stage of a swap's way, in the recorded shape.
const stageOf = (r, stage, outId = txidOf(`payout of ${r.txid}`).toUpperCase()) => {
  const id = r.txid.toUpperCase()
  const to = { chain: asset(r.to).chain, to_address: r.toAddress }
  const back = { chain: NET_CHAIN[r.from], to_address: r.refundAddress }
  const done = { inbound_observed: { completed: true }, inbound_confirmation_counted: { completed: true }, inbound_finalised: { completed: true } }
  const over = { ...done, swap_status: { pending: false }, swap_finalised: { completed: true } }
  if (stage === 'seen') return { tx: { id }, stages: { inbound_observed: { completed: true }, inbound_finalised: { completed: false } } }
  if (stage === 'swapping') return { tx: { id }, stages: { ...done, swap_status: { pending: true } } }
  if (stage === 'paying') return { tx: { id }, stages: { ...over, outbound_signed: { completed: false } }, planned_out_txs: [{ ...to, refund: false }] }
  if (stage === 'none') return { tx: { id }, stages: over }
  if (stage === 'refunded') return { tx: { id }, stages: { ...over, outbound_signed: { completed: true } }, planned_out_txs: [{ ...back, refund: true }], out_txs: [{ id: outId, ...back, memo: `REFUND:${id}` }] }
  return { tx: { id }, stages: { ...over, outbound_signed: { completed: true } }, planned_out_txs: [{ ...to, refund: false }], out_txs: [{ id: outId, ...to, memo: `OUT:${id}` }] }
}
// one swap server's own answers, by transaction id; any other id it has never seen
const tell = (i, answers) => { world.over[i].status = (_p, tail) => json(answers[tail.toLowerCase()] ?? UNKNOWN) }
const tellBoth = (answers) => { for (const i of [0, 1]) tell(i, answers) }
const statusAsksSince = (from) => asked.slice(from).filter((q) => q.kind === 'status')

await group('H1', async () => {
  check('H0 the two operators\' servers are known before anything is asked', SERVERS.length === 2 && SERVERS.every((b) => /^https:\/\/[a-z0-9.-]+(?:\/[a-z0-9_/-]*)?$/.test(b)), SERVERS.join())
  const wantRate = { 'doge>btc': 2000n, 'ltc>btc': 25n, 'btc>ltc': 5n, 'btc>tron-usdt': 5n, 'doge>tron-usdt': 2000n }
  for (const pair of Object.keys(H_ASK)) {
    await fresh()
    const a = H_ASK[pair]
    const chain = CHAIN_OF[a.from]
    const rec = F.quotes[`${poolName(a.from === 'btc' ? 'b' : a.from === 'ltc' ? 'l' : 'd')}>${poolName(asset(a.to).pool)} fee`].body
    const mark = requests.length
    const p = await prepare(pair)
    const tx = read(chain, p.built.hex)
    const vault = myVaultAddress(a.from, NAMED)
    const expected = BigInt(rec.expected_amount_out)
    const payoutFee = BigInt(rec.fees.outbound)
    const step = a.to === 'tron-usdt' ? 100n : 1n
    const promise = (expected * 9900n) / 10000n
    const text = SHORT[a.to] ?? `TRON.USDT-${asset(a.to).pool.slice(-12)}`
    const memo = `=:${text}:${DEST[a.to]}:${myLimit(expected, payoutFee)}/1/1:t:50`
    const first = H_WALLET[a.from]().utxos[1]
    check(`H1 ${pair}: what is ready to sign pays this suite's own sum of the swap network's address the exact amount, returns change to the first input's address, and carries "${memo.slice(0, 24)}…" for ONE piece, with this suite's own sum of the limit`,
      tx.outs.length === 3 && tx.outs[0].address === vault && tx.outs[0].value === a.amount && tx.outs[1].address === first.address && tx.outs[2].value === 0n && tx.outs[2].script === opReturn(memo) && memo.length <= 80 &&
        p.limit === myLimit(expected, payoutFee) && tx.raw.inputs.every((i) => i.sequence === 0xffffffff) && tx.raw.lockTime === 0, `${p.built.memo} | ${big(tx.outs)}`)
    check(`H1a ${pair}: the limit written is not what the review shows as "at least": that is the least the swap can pay once Kailah's fee and the payout fee are off, 1% under what the quote expects${step === 100n ? ', cut to the millionth the coin is paid in' : ''}, and by this suite's model the network can pay no less under that limit, with the payout fee up to twice the quoted one`,
      p.minimum === promise - (promise % step) && p.minimum === myLeast(p.limit, payoutFee, step) && p.minimum < p.limit && networkPays(p.limit + 2n * payoutFee, 2n * payoutFee, p.limit, 50n, step) >= p.minimum &&
        networkPays(p.limit + 2n * payoutFee, 2n * payoutFee, p.limit, 50n, step) - p.minimum <= step && networkPays(p.limit + payoutFee - 1n, payoutFee, p.limit, 50n, step) === null, `limit ${p.limit}, at least ${p.minimum}`)
    const inWorth = micro(a.amount, PRICES[a.from])
    check(`H1b ${pair}: and it says so: the coin, the address, what to expect, the costs, what a refund would cost, the worth of both sides, the time, and the unlock it belongs to`,
      p.from === a.from && p.to.id === a.to && p.toAddress === DEST[a.to] && p.built.toAddress === vault && p.built.amount === a.amount && p.built.memo === memo && p.built.refundAddress === first.address && p.built.txid === tx.txid &&
        p.expected === expected && p.fees.total === BigInt(rec.fees.total) && p.fees.affiliate === BigInt(rec.fees.affiliate) && p.refundCost === BigInt(entry(F.inbound.liquify, NET_CHAIN[a.from]).outbound_fee) &&
        p.prices.inUsdMicro === inWorth && p.prices.warn === false && p.prices.gapBps > 0 && p.prices.gapBps < 300 && p.costBps > 0 && p.costBps < 500 && p.seconds === rec.total_swap_seconds && p.at === clock && p.goodUntil === clock + 60_000 && p.session === sec.storeSession(),
      big({ ...p, built: undefined, to: p.to?.id }))
    const paid = BigInt(p.built.vbytes) * wantRate[pair]
    check(`H1c ${pair}: the miner fee is at ${wantRate[pair]} per vB (${a.from === 'doge' ? 'the wallet\'s own rate, not the network\'s 750,000' : a.from === 'ltc' ? 'the smaller of the network\'s two figures, the 25 in its quote (its address lists say 36), above the wallet\'s 20' : 'the wallet\'s 5, above the network\'s 4 and 3'}), and under 5% of the amount`,
      (p.built.fee >= paid ? p.built.fee - paid : paid - p.built.fee) <= 2n * wantRate[pair] && p.built.fee <= a.amount / 20n, `fee ${p.built.fee} for ${p.built.vbytes} vB`)
    const q = asked.filter((r) => r.kind === 'quote')
    check(`H1d ${pair}: both operators were asked, once each, for their keys and addresses, for the fee name's record, for the height and for the settings, and neither about any single block (they named the same key at once); the quote was asked WITH the receiving address, the amount and the fee, for a swap in ONE piece (so what it expects is what one piece makes), and its text was not what got signed`,
      [0, 1].every((i) => count('vaults', i) === 1 && count('inbound', i) === 1 && count('feeName', i) === 1 && count('lastblock', i) === 1 && count('mimir', i) === 1) && count('pools', 0) === 1 && count('pools', 1) === 0 && count('inboundAt') === 0 && q.length === 1 && q[0].server === 0 &&
        q.every((r) => r.params.destination === DEST[a.to] && r.params.amount === String(a.amount) && r.params.affiliate === 't' && r.params.affiliate_bps === '50' && poolName(r.params.from_asset) === asset(a.from).pool &&
          r.params.streaming_interval === '1' && r.params.streaming_quantity === '1') &&
        asked.filter((r) => r.kind === 'feeName').every((r) => r.tail === 't') && !p.built.memo.includes(':0/1/'), big(q.map((r) => r.params)))
    const order = asked.map((r) => r.kind)
    const where = Math.min(order.indexOf('vaults'), order.indexOf('inbound'))
    const went = requests.slice(mark).map((r) => r.url.startsWith(COINBASE))
    check(`H1g ${pair}: asked in this order: the wallet's own prices; then the pools, the fee name's record, the height and the settings; then the quote; and LAST, with nothing asked after it, where to send the swap`,
      went.includes(true) && went.lastIndexOf(true) < went.indexOf(false) && order.length === 12 && ['pools', 'feeName', 'lastblock', 'mimir'].every((k) => order.includes(k) && order.lastIndexOf(k) < order.indexOf('quote')) &&
        order.lastIndexOf('quote') < where && order.slice(where).length === 4 && order.slice(where).every((k) => k === 'vaults' || k === 'inbound'), order.join(' '))
  }
  // A limit too long to write in full. No such swap could be recorded (Ethereum was halted), so here
  // Ethereum is taken as open and the figures of the dollar quote recorded for TRON stand in for its
  // own, under Ethereum's pool name: an answer made up from a recorded one, not a recorded answer.
  const ethWorld = async (quoteOf) => {
    await fresh()
    for (const l of world.inbound) Object.assign(entry(l, 'ETH'), { halted: false, chain_trading_paused: false })
    for (const m of world.mimir) m.HALTSIGNINGETH = 0
    for (const l of world.pools) l.find((x) => x.asset === asset('eth-usdc').pool).trading_halted = false
    world.over[0].quote = (params) => json({ ...quoteOf(copy(F.quotes['BTC.BTC>TRON.USDT fee'].body)), expiry: Math.floor(clock / 1000) + 600, memo: `=:ETH.USDC:${params.destination}:0/1/1:t:50` })
    const wb = H_WALLET.btc()
    return xs.prepareXSwap({ chain: BTC, to: asset('eth-usdc'), toAddress: VEC.evm, amount: 400000n, utxos: wb.utxos, keyFor: wb.keyFor, ownFeeRate: 5n, fee: FEE, session: sec.storeSession(), gate: { of: 'utxo', chainId: 'btc', account: 'seed', last: null } }).catch((e) => e)
  }
  const tight = await ethWorld((body) => ({ ...body, fees: { ...body.fees, asset: asset('eth-usdc').pool } }))
  const tp = tight instanceof Error ? [] : tight.built.memo.split(':')
  const tightText = String(tp[3] ?? '').split('/')[0]
  const contract = asset('eth-usdc').pool.slice('ETH.USDC-'.length)
  const whole = myLimit(18581146943n, 275069600n)
  check('H1e when the limit is too long to write in full (dollars to a 0x address), the instruction still fits in 80 bytes, the limit is written shorter and never higher, and the prepared swap carries the limit as written, not the one first worked out',
    !(tight instanceof Error) && tight.built.memo.length <= 80 && read(BTC, tight.built.hex).outs.at(-1).script === opReturn(tight.built.memo) && String(tp[1]).startsWith('ETH.USDC-') && String(tp[1]).length >= 'ETH.USDC-'.length + 6 &&
      contract.endsWith(String(tp[1]).slice('ETH.USDC-'.length)) && tp[2] === VEC.evm && /^[1-9]\d{4,}e\d+$/.test(tightText) && limitOf(tightText) === tight.limit && tight.limit < whole && tight.limit >= whole - 1000000n && tp[3] === `${tightText}/1/1`,
    tight instanceof Error ? said(tight) : `${tight.built.memo} (${tight.built.memo.length}), limit ${tight.limit}`)
  const tightWorst = tight instanceof Error ? null : networkPays(tight.limit + 550139200n, 550139200n, tight.limit, 50n, 100n)
  check('H1e2 ...and the "at least" it shows follows the limit as written: lower than the 183.953354 a whole limit would give, this suite\'s own sum from the written limit, a whole number of millionths, and no more than the network could pay under that limit by the model',
    !(tight instanceof Error) && tight.minimum === myLeast(tight.limit, 275069600n, 100n) && tight.minimum < 18395335400n && tight.minimum >= 18394000000n && tight.minimum % 100n === 0n && tightWorst !== null && tight.minimum <= tightWorst &&
      tightWorst < 18395335400n, tight instanceof Error ? said(tight) : `limit ${tight.limit}, at least ${tight.minimum}, the model's least ${tightWorst}`)
  // the same answer as the network recorded it, figures for TRON's dollars and all
  const otherCoin = await ethWorld((body) => body)
  check('H1f a quote that says it is for another coin than the one asked about (TRON\'s dollars where Ethereum\'s were asked) is no quote for this swap: refused as an answer the wallet couldn\'t read, though every figure in it reads and passes',
    refused(otherCoin, { cls: xs.XSwapUnavailable, re: /couldn['\u2019]t read/ }) && F.quotes['BTC.BTC>TRON.USDT fee'].body.fees.asset === asset('tron-usdt').pool, otherCoin instanceof Error ? said(otherCoin) : 'prepared')
  const toOperators = requests.filter((r) => SERVERS.some((b) => r.url.startsWith(`${b}/`)))
  check('H2 every request so far was a plain GET with no headers of its own (so a browser sends no preflight), none went anywhere but the two operators and the price service, and every one to an operator carried a deadline, of exactly 15 s (one asked of the browser for each request)',
    requests.length > 20 && requests.every((r) => r.method === 'GET' && r.body === undefined && (r.headers === undefined || Object.keys(r.headers).length === 0)) && unexpected.length === 0 &&
      toOperators.every((r) => r.signal instanceof AbortSignal) && deadlinesAsked.length === toOperators.length && deadlinesAsked.every((ms) => ms === 15_000),
    `${unexpected.slice(0, 3).join(' | ')} | ${toOperators.length} requests, deadlines asked: ${[...new Set(deadlinesAsked)].join()} (${deadlinesAsked.length})`)
})

await group('H2', async () => {
  const no = async (label, setup, o = {}, opts = {}) => {
    await fresh()
    setup?.()
    const e = await rejects(() => prepare(opts.pair ?? 'doge>btc', o))
    const ok = refused(e, opts)
    return ok ? null : `${label}: ${e === null ? 'prepared' : `${e.constructor.name} "${said(e)}"`}`
  }
  const report = (list) => list.filter((x) => x !== null).join(' | ')
  await fresh()
  const before = requests.length
  const offs = { 'no name': { ...FEE, name: '' }, 'a fee of 0.49%': { ...FEE, bps: 49 }, 'no fee': { ...FEE, bps: 0 }, 'no owner to hold the name\'s record to': { ...FEE, owner: '' }, 'no address the name must pay': { ...FEE, pays: '' },
    'the name alone, as this wallet first had it': { name: 't', bps: 50 }, 'a payout coin without its address': { ...FEE, asset: 'BTC.BTC' } }
  const stayedOn = []
  for (const [label, fee] of Object.entries(offs)) if (!refused(await rejects(() => prepare('doge>btc', { fee })), { cls: xs.XSwapRefused, re: /aren['\u2019]t switched on/ })) stayedOn.push(label)
  check('H3 without a fee name, or without the owner and the address its record is held to, the feature is off: nothing is prepared and nothing is asked of any server; a fee other than the 0.5% disclosed is refused the same way',
    stayedOn.length === 0 && requests.length === before, `${stayedOn.join(', ')} | ${requests.length - before} requests`)
  const hold = { cls: xs.XSwapUnavailable, re: /^Swaps are on hold: the wallet can['\u2019]t confirm its fee record on the swap network\. Nothing was sent\.$/ }
  const reach = { cls: xs.XSwapUnavailable, re: /^Couldn['\u2019]t reach the swap network right now\. Nothing was sent; try again in a few minutes\.$/ }
  const TOP = F.lastblock[0].thorchain
  const someoneElse = thorpub('thor', bytes('someone else on the swap network', 20))
  const noSuchName = () => refusal(F.feeNameUnknown)
  const h4 = report([
    await no('both records end exactly 100,800 blocks on', () => { for (const n of world.feeName) n.expire_block_height = TOP + 100800 }, {}, hold),
    await no('the second operator\'s record alone ends exactly 100,800 blocks on', () => { world.feeName[1].expire_block_height = TOP + 100800 }, {}, hold),
    await no('the lease ended', () => { for (const n of world.feeName) n.expire_block_height = TOP - 5 }, {}, hold),
    await no('the second operator is a block ahead, and by ITS height the lease is a block short', () => { for (const n of world.feeName) n.expire_block_height = TOP + 100801; for (const r of world.lastblock[1]) r.thorchain = TOP + 1 }, {}, hold),
    await no('the first operator is the one a block ahead', () => { for (const n of world.feeName) n.expire_block_height = TOP + 100801; for (const r of world.lastblock[0]) r.thorchain = TOP + 1 }, {}, hold),
    await no('the name has no address on the swap network\'s chain, says the first operator', () => { world.feeName[0].aliases = [] }, {}, hold),
    await no('the name pays another address, says the second operator', () => { world.feeName[1].aliases[0].address = someoneElse }, {}, hold),
    await no('the name has another owner, says the first operator', () => { world.feeName[0].owner = someoneElse }, {}, hold),
    await no('a payout coin has appeared in the second operator\'s record', () => { Object.assign(world.feeName[1], { preferred_asset: F.feeNameWithPayoutCoin.preferred_asset, aliases: [...world.feeName[1].aliases, { chain: 'ETH', address: VEC.evm }] }) }, {}, hold),
    await no('the second operator answers as the network does for a name that ran out', () => { world.feeName[1] = { ...copy(F.feeNameLapsed), name: 't' } }, {}, hold),
  ])
  check('H4 a fee name whose record, from EITHER operator, runs short by the higher of the two heights, is over, pays another address or none, has another owner, or has gained a payout coin puts swaps on hold, in the words "Swaps are on hold: the wallet can\'t confirm its fee record on the swap network. Nothing was sent."', h4 === '', h4)
  const h4b = report([
    await no('the first operator says there is no such name', () => { world.over[0].feeName = noSuchName }, {}, hold),
    await no('the second operator says so', () => { world.over[1].feeName = noSuchName }, {}, hold),
    await no('both say so', () => { for (const o of world.over) o.feeName = noSuchName }, {}, hold),
    await no('the name the wallet carries is one the network doesn\'t hold', undefined, { fee: { ...FEE, name: 'tt' } }, hold),
  ])
  const stopped = [count('feeName', 0), count('feeName', 1), count('quote'), count('vaults'), count('inbound')].join()
  check('H4b "no such name" is an answer, and it is not silence: the network\'s own words for it (HTTP 400, code 3, "THORName doesn\'t exist", as recorded) from either operator put swaps on hold; and a hold comes before any quote is asked for and before the wallet asks where to send anything',
    h4b === '' && stopped === '1,1,0,0,0', `${h4b} | asked ${stopped}`)
  const unknownWords = JSON.parse(F.feeNameUnknown.text).message
  const h4c = report([
    await no('the first operator gives no record', () => { world.over[0].feeName = silent }, {}, reach),
    await no('the second operator\'s record is a server error (HTTP 502)', () => { world.over[1].feeName = () => new Response('bad gateway', { status: 502 }) }, {}, reach),
    await no('the second operator gives no height', () => { world.over[1].lastblock = silent }, {}, reach),
    await no('the first operator\'s height is rate limited (HTTP 429)', () => { world.over[0].lastblock = () => new Response('slow down', { status: 429 }) }, {}, reach),
    await no('neither operator gives the height', () => { for (const o of world.over) o.lastblock = () => json({ code: 13 }, 400) }, {}, reach),
    await no('a refusal in the network\'s form that is not "no such name" (the 404 this suite once made up)', () => { world.over[0].feeName = () => json({ code: 5, message: 'thorname not found', details: [] }, 404) }, {}, reach),
    await no('the words for "no such name" under another code', () => { world.over[1].feeName = () => json({ code: 13, message: unknownWords, details: [] }, 400) }, {}, reach),
    await no('the code and the words under another status (HTTP 404)', () => { world.over[1].feeName = () => json({ code: 3, message: unknownWords, details: [] }, 404) }, {}, reach),
    await no('the code and the status with other words', () => { world.over[0].feeName = () => json({ code: 3, message: 'invalid request', details: [] }, 400) }, {}, reach),
    await no('a gateway\'s page where the record should be (HTTP 403)', () => { world.over[0].feeName = () => new Response('<html><body><h1>403 Forbidden</h1></body></html>', { status: 403 }) }, {}, reach),
  ])
  const noHeight = await no('a height answer with no height in it', () => { world.lastblock[1] = [{ chain: 'BTC', last_observed_in: 979346 }] }, {}, { cls: xs.XSwapUnavailable, re: /couldn['\u2019]t read/ })
  check('H4c ...while an operator that gives no record or no height, a server error, a rate limit, a gateway\'s page, or any refusal that is not exactly the network\'s "no such name" says nothing about the name: that is "couldn\'t reach the swap network", never "on hold"; and a height answer without a height is unreadable',
    h4c === '' && noHeight === null, `${h4c} | ${noHeight}`)
  await fresh()
  for (const n of world.feeName) n.expire_block_height = TOP + 100801
  check('H4d one block more than a week of lease, by both records and both heights, is enough (the height is the swap network\'s own, not Bitcoin\'s beside it in the same answer)', (await rejects(() => prepare('doge>btc'))) === null && F.lastblock[0].last_observed_in < 1_000_000)
  // a name that is paid in a coin of its choice
  const WITH = F.feeNameWithPayoutCoin
  const coinChain = WITH.preferred_asset.split('.')[0]
  const feeCoin = { name: WITH.name, bps: 50, owner: WITH.owner, pays: WITH.aliases.find((x) => x.chain === 'THOR').address, asset: WITH.preferred_asset, assetPays: WITH.aliases.find((x) => x.chain === coinChain).address }
  await fresh()
  world.feeName = [copy(WITH), copy(WITH)]
  const coinPaid = await rejects(() => prepare('doge>btc', { fee: feeCoin }))
  const h4e = report([
    await no('the same record held to a fee with no payout coin', () => { world.feeName = [copy(WITH), copy(WITH)] }, {}, hold),
    await no('the second operator lists another address for the coin', () => { world.feeName = [copy(WITH), { ...copy(WITH), aliases: WITH.aliases.map((x) => (x.chain === coinChain ? { chain: coinChain, address: VEC.evm } : x)) }] }, { fee: feeCoin }, hold),
    await no('the first operator\'s record has dropped the payout coin', () => { world.feeName = [{ ...copy(WITH), preferred_asset: '.' }, copy(WITH)] }, { fee: feeCoin }, hold),
  ])
  check('H4e the other way a name is paid, in a coin of its choice at an address on that coin\'s chain: with the fee saying which coin and which address, the stranger\'s record as recorded prepares a swap; held to a fee with no payout coin, or with another address for the coin, or with the coin dropped, it is on hold',
    WITH.name === 't' && coinPaid === null && h4e === '', `${said(coinPaid)} | ${h4e}`)
  // What the swap screen asks before it scans the coin's addresses (audit 2026-12-16, core-2): a record on
  // hold used to be found only by prepare, after a full scan, and every Continue scanned again.
  const nameNow = async (setup, fee = FEE) => {
    await fresh()
    setup?.()
    const mark = asked.length
    const sent = requests.length
    const e = await rejects(() => xs.xswapNameCheck(fee))
    return { e, asked: asked.slice(mark).map((q) => `${q.kind}${q.server}`).sort().join(), requests: requests.length - sent }
  }
  const nameReads = 'feeName0,feeName1,lastblock0,lastblock1'
  const nameGood = await nameNow()
  const nameOwner = await nameNow(() => { world.feeName[1].owner = someoneElse })
  const nameShort = await nameNow(() => { for (const n of world.feeName) n.expire_block_height = TOP + 100800 })
  const nameUnknown = await nameNow(() => { world.over[0].feeName = noSuchName })
  const nameSilent = await nameNow(() => { world.over[1].feeName = silent })
  const nameOff = await nameNow(undefined, { ...FEE, owner: '' })
  check('H4f the swap screen can read the fee name\'s record before it scans the coin\'s addresses (xswapNameCheck; K6d holds where the screen asks it): both operators\' records and both heights, as prepare reads them, and nothing else (no pools, quote, address lists, settings or price). A good record passes; another owner, or a lease a week short, from either operator, or "no such name", is "on hold" in prepare\'s own words; an operator that gives no record is "couldn\'t reach"; with no owner pinned swaps are off and nothing is asked',
    nameGood.e === null && nameGood.asked === nameReads && nameGood.requests === 4 && refused(nameOwner.e, hold) && nameOwner.asked === nameReads && refused(nameShort.e, hold) && refused(nameUnknown.e, hold) &&
      refused(nameSilent.e, reach) && refused(nameOff.e, { cls: xs.XSwapRefused, re: /aren['’]t switched on/ }) && nameOff.requests === 0,
    [nameGood, nameOwner, nameShort, nameUnknown, nameSilent, nameOff].map((r) => `${r.e === null ? 'passed' : said(r.e)} [${r.asked}; ${r.requests} requests]`).join(' | '))
  const cant = { cls: xs.XSwapUnavailable, re: CANT }
  const h5 = report([
    await no('the second operator gives no keys and no addresses', () => { world.over[1].vaults = silent; world.over[1].inbound = silent }, {}, cant),
    await no('the first operator gives no list of keys', () => { world.over[0].vaults = silent }, {}, cant),
    await no('the first operator gives no addresses', () => { world.over[0].inbound = silent }, {}, cant),
    await no('the second operator\'s list of keys fails (HTTP 502)', () => { world.over[1].vaults = () => new Response('bad gateway', { status: 502 }) }, {}, cant),
    await no('the second operator\'s addresses are rate limited (HTTP 429)', () => { world.over[1].inbound = () => new Response('slow down', { status: 429 }) }, {}, cant),
    await no('the second operator answers with a page of text', () => { world.over[1].vaults = () => new Response('<html>maintenance</html>', { status: 200 }) }, {}, cant),
    await no('the second operator lists another address for the key', () => { entry(vaultIn(world.vaults[1], NAMED).addresses, 'DOGE').address = stranger(DOGE, 30) }, {}, cant),
    await no('the second operator no longer lists the key as active', () => { vaultIn(world.vaults[1], NAMED).status = 'InactiveVault' }, {}, cant),
    await no('the second operator names a key that is in no list', () => { const k = thorpub('thorpub', [...AMINO, 2, ...bytes('a key nobody lists', 32)]); Object.assign(entry(world.inbound[1], 'DOGE'), { pub_key: k, address: myVaultAddress('doge', k) }) }, {}, cant),
  ])
  check('H5 the address is confirmed by BOTH operators or the swap is refused in the words "Can\'t confirm where to send this swap right now. Nothing was sent.": one giving no answer, failing, rate limited, answering with a page, or disagreeing', h5 === '', h5)
  const h5b = report([await no('the second operator is down', () => { world.down[1] = true }, {}, reach), await no('the first operator is down', () => { world.down[0] = true }, {}, reach)])
  check('H5b ...and with either operator down altogether there is no swap, as "couldn\'t reach": the fee name\'s record and the height are asked of both as well, and those come first', h5b === '', h5b)
  const h6 = report([
    await no('Dogecoin is halted, says the second operator', () => { entry(world.inbound[1], 'DOGE').halted = true }),
    await no('Bitcoin trading is paused, says the first', () => { entry(world.inbound[0], 'BTC').chain_trading_paused = true }),
    await no('the pool of the coin wanted is halted', () => { for (const l of world.pools) l.find((p) => p.asset === 'BTC.BTC').trading_halted = true }),
    await no('the pool of the coin wanted is only staged', () => { for (const l of world.pools) l.find((p) => p.asset === 'BTC.BTC').status = 'Staged' }),
    await no('the coin wanted has no pool', () => { world.pools = world.pools.map((l) => l.filter((p) => p.asset !== 'BTC.BTC')) }),
    // the coin SENT, the same three ways: the form checked it, and it can close before the review
    await no('the pool of the coin sent is halted', () => { for (const l of world.pools) l.find((p) => p.asset === 'DOGE.DOGE').trading_halted = true }, {}, { cls: xs.XSwapUnavailable, re: /paused Dogecoin for now/ }),
    await no('the pool of the coin sent is only staged', () => { for (const l of world.pools) l.find((p) => p.asset === 'DOGE.DOGE').status = 'Staged' }, {}, { cls: xs.XSwapUnavailable, re: /paused Dogecoin for now/ }),
    await no('the coin sent has no pool', () => { world.pools = world.pools.map((l) => l.filter((p) => p.asset !== 'DOGE.DOGE')) }, {}, { cls: xs.XSwapUnavailable, re: /paused Dogecoin for now/ }),
    await no('a deeper look-alike of the token wanted has appeared', () => { for (const l of world.pools) l.push({ asset: `TRON.USDT-TXYZ${asset('tron-usdt').pool.slice(-30)}`, status: 'Available', trading_halted: false, balance_rune: '999999999999999999' }) }, {}, { pair: 'doge>tron-usdt' }),
    await no('the receiving address is one of another network', undefined, { toAddress: VEC.ltc }),
    await no('the receiving address is misspelt', undefined, { toAddress: `${VEC.btc.slice(0, -1)}x` }),
    await no('Ethereum, halted as recorded', undefined, { to: cfg.xswapAsset?.('eth'), toAddress: VEC.evm }),
  ])
  check('H6 a stopped network, a pool that is halted, staged, missing or shadowed by a look-alike, or a receiving address that is not one for the coin: refused; the pool of the coin sent as much as the one wanted, as a pause of that coin', h6 === '', h6)
  const h7 = report([
    await no('the network refuses the quote: trading halted (HTTP 400)', () => { world.over[0].quote = () => refusal(F.quotes['halted: BTC.BTC>ETH.ETH fee']) }),
    await no('the network refuses the quote: under its dust threshold', () => { world.over[0].quote = () => refusal(F.quotes['under the dust threshold: DOGE.DOGE>BTC.BTC fee']) }),
    await no('the quote is the recorded one for 20 DOGE: half of it costs', () => { world.over[0].quote = () => json({ ...F.quotes['small but answered: 20 DOGE>BTC.BTC fee'].body, expiry: Math.floor(clock / 1000) + 600 }) }),
    await no('the quote carries no Kailah fee', () => { world.over[0].quote = () => json({ ...F.quotes['DOGE.DOGE>BTC.BTC'].body, expiry: Math.floor(clock / 1000) + 600 }) }),
    await no('the quote\'s own text names another receiver', () => { world.over[0].quote = (params) => json({ ...F.quotes['DOGE.DOGE>BTC.BTC fee'].body, memo: `=:b:${stranger(BTC, 31)}:0/1/1:t:50`, expiry: Math.floor(clock / 1000) + 600, asked: params.amount }) }),
    await no('the quote ends in 30 seconds', () => { world.over[0].quote = () => json({ ...F.quotes['DOGE.DOGE>BTC.BTC fee'].body, expiry: Math.floor(clock / 1000) + 30 }) }),
    await no('the quote is not a quote', () => { world.over[0].quote = () => json({ hello: 'world' }) }),
    await no('a refund would cost more than 5% of the amount', () => { for (const l of world.inbound) entry(l, 'DOGE').outbound_fee = '20000000001' }),
    await no('the amount is under the network\'s smallest', () => { world.over[0].quote = () => json({ ...F.quotes['DOGE.DOGE>BTC.BTC fee'].body, recommended_min_amount_in: '400000000001', expiry: Math.floor(clock / 1000) + 600 }) }),
  ])
  check('H7 a quote that is refused, too dear, without the fee disclosed, for another receiver, about to end or unreadable, a refund that would cost too much, or an amount under the smallest: refused', h7 === '', h7)
  await fresh()
  world.over[0].quote = () => refusal(F.quotes['halted: BTC.BTC>ETH.ETH fee'])
  await rejects(() => prepare('doge>btc'))
  check('H7b a definite "no" from the first operator is the answer: the second is not asked the same question', count('quote', 0) === 1 && count('quote', 1) === 0, `${count('quote', 0)} and ${count('quote', 1)}`)
  const through = []
  for (const [label, kind, how] of [['pools: HTTP 503', 'pools', () => new Response('unavailable', { status: 503 })], ['quote: HTTP 429', 'quote', () => new Response('slow down', { status: 429 })],
    ['pools: no answer', 'pools', silent], ['settings: no answer', 'mimir', silent], ['settings: HTTP 500', 'mimir', () => new Response('oops', { status: 500 })], ['settings: a page of text', 'mimir', () => new Response('<html>maintenance</html>', { status: 200 })]]) {
    await fresh()
    world.over[0][kind] = how
    const e = await rejects(() => prepare('doge>btc'))
    if (e !== null || count(kind, 1) < 1) through.push(`${label}: ${said(e)}, second operator asked ${count(kind, 1)} times`)
  }
  check('H8 for the pools, the quote and the settings one operator is enough: when the first gives no answer, a 5xx, a 429 or a page of text, the second\'s answer is read and the swap is prepared', through.length === 0, through.join(' | '))
  // Which refusals are the network's own. Its own is JSON with a numeric code and a message (all 16 seen
  // were HTTP 400, code 3). Anything else with a 4xx on it comes from something in front of the network.
  const NOT_THE_NETWORKS = [
    ['a gateway\'s page (HTTP 403, HTML)', () => new Response('<html><body><h1>403 Forbidden</h1></body></html>', { status: 403 })],
    ['a line of text (HTTP 404)', () => new Response('404 page not found', { status: 404 })],
    ['a gateway\'s own JSON, with no code (HTTP 401)', () => json({ message: 'missing api key' }, 401)],
    ['JSON with a code and no message (HTTP 400)', () => json({ code: 3, details: [] }, 400)],
    ['JSON whose code is text (HTTP 400)', () => json({ code: '3', message: 'amount less than dust threshold: invalid request', details: [] }, 400)],
    ['a list where the refusal should be (HTTP 400)', () => json([{ code: 3, message: 'amount less than dust threshold: invalid request' }], 400)],
    ['half an answer (HTTP 400)', () => new Response('{"code":3,"message":"amount less th', { status: 400 })],
  ]
  const stood = []
  for (const kind of ['quote', 'pools', 'mimir']) for (const [label, how] of NOT_THE_NETWORKS) {
    await fresh()
    world.over[0][kind] = how
    const e = await rejects(() => prepare('doge>btc'))
    if (e !== null || count(kind, 1) < 1) stood.push(`${kind}, ${label}: ${said(e)}, second operator asked ${count(kind, 1)} times`)
  }
  check(`H8b a refusal (4xx) is the network's answer only in the network's own form, JSON with a numeric code and a message. In any other dress it comes from something between the wallet and the network, and counts as no answer: the second operator's answer is read and the swap is prepared (${NOT_THE_NETWORKS.length} such answers, each for the quote, the pools and the settings)`,
    stood.length === 0, stood.slice(0, 3).join(' | '))
  const misread = []
  for (const kind of ['lastblock', 'feeName']) for (const server of [0, 1]) for (const [label, how] of NOT_THE_NETWORKS) {
    await fresh()
    world.over[server][kind] = how
    const e = await rejects(() => prepare('doge>btc'))
    if (!refused(e, reach) || count('quote') !== 0 || count('vaults') !== 0) misread.push(`${kind} from operator ${server + 1}, ${label}: ${said(e)}`)
  }
  check(`H8e for the fee name's record and the height, where BOTH operators must answer, the same ${NOT_THE_NETWORKS.length} answers from either one count as no answer too: "couldn't reach the swap network", never "on hold" and never a swap on one operator's word (${NOT_THE_NETWORKS.length * 4} cases)`, misread.length === 0, misread.slice(0, 3).join(' | '))
  // An answer that is neither a 200 nor a 4xx is no refusal, whatever its body says: a 2xx of another kind,
  // or a 3xx the browser didn't follow, dressed in the network's own form.
  const NOT_A_REFUSAL = [
    ['HTTP 201, in the network\'s form', () => json({ code: 3, message: 'amount less than dust threshold: invalid request', details: [] }, 201)],
    ['HTTP 302, in the network\'s form', () => json({ code: 3, message: 'amount less than dust threshold: invalid request', details: [] }, 302)],
  ]
  const tookForNo = []
  for (const kind of ['quote', 'pools', 'mimir', 'lastblock', 'feeName']) for (const [label, how] of NOT_A_REFUSAL) {
    await fresh()
    world.over[0][kind] = how
    const e = await rejects(() => prepare('doge>btc'))
    const both = kind === 'lastblock' || kind === 'feeName'
    if (both ? !refused(e, reach) : e !== null || count(kind, 1) < 1) tookForNo.push(`${kind}, ${label}: ${said(e)}, second operator asked ${count(kind, 1)} times`)
  }
  check(`H8f an answer that is neither a 200 nor a 4xx (a 201, or a redirect the browser didn't follow) is no answer, even in the network's own form with a code and a message: never read as the network's refusal. For the quote, the pools and the settings the second operator's answer is read and the swap is prepared; for the fee name's record and the height it is "couldn't reach the swap network" (${NOT_A_REFUSAL.length * 5} cases)`,
    tookForNo.length === 0, tookForNo.slice(0, 3).join(' | '))
  await fresh()
  // the words are the network's source's (never recorded): this operator's copy of the chain is behind
  world.over[0].quote = () => json({ code: 3, message: 'failed to simulate swap: refusing quote on node with stale state: invalid request', details: [] }, 400)
  const behind = await rejects(() => prepare('doge>btc'))
  await fresh()
  for (const o of world.over) o.quote = () => json({ code: 3, message: 'refusing quote on node with stale state: invalid request', details: [] }, 400)
  const bothBehind = await rejects(() => prepare('doge>btc'))
  check('H8c one operator saying, in the network\'s own form, that ITS copy of the chain is behind says nothing about the swap: the second is asked and the swap is prepared; with both behind it is "try later", not a refusal of the swap',
    behind === null && refused(bothBehind, { cls: xs.XSwapUnavailable, re: /Couldn['\u2019]t reach the swap network/ }), `${said(behind)} | ${said(bothBehind)}`)
  // The live suite (check-xswaplive) reads each answer by outcome(), which says it reads a 4xx as the
  // wallet's getOne does and is kept self-contained so it can be lifted out of that file's text (review 3,
  // TD1: no suite held the two together). Lifted here and handed the same answers as the wallet, through
  // the first operator, each reading must come out as written below, and the two must agree. What the
  // wallet made of an answer is read from what it did: asked the second operator (away), stopped with the
  // network's refusal and asked no one else (refused), or took the answer (ok).
  const liveText = readFileSync('scripts/check-xswaplive.mjs', 'utf8')
  const liftedText = /^function outcome\(entry\) \{\n[\s\S]*?\n\}$/m.exec(liveText)?.[0]
  const outcome = liftedText === undefined ? null : new Function(`${liftedText}\nreturn outcome`)()
  const ownForm = JSON.stringify({ code: 3, message: 'amount less than dust threshold: invalid request', details: [] })
  const ANSWERS = [
    ['a server\'s page (HTTP 404, HTML)', 404, '<html><head><title>404 Not Found</title></head><body><center><h1>404 Not Found</h1></center><hr><center>nginx</center></body></html>', 'away'],
    ['a line of text (HTTP 400)', 400, 'Bad Request', 'away'],
    ['JSON with no code (HTTP 400)', 400, JSON.stringify({ message: 'bad request' }), 'away'],
    ['JSON whose code is text (HTTP 400)', 400, JSON.stringify({ code: '3', message: 'amount less than dust threshold: invalid request', details: [] }), 'away'],
    ['the server\'s own copy of the chain behind (HTTP 400, code 3)', 400, JSON.stringify({ code: 3, message: 'failed to simulate swap: refusing quote on node with stale state: invalid request', details: [] }), 'away'],
    ['the network\'s own refusal, as recorded (HTTP 400, code 3)', F.feeNameUnknown.status, F.feeNameUnknown.text, 'refused'],
    ['the network\'s own form with HTTP 403', 403, ownForm, 'refused'],
    ['a bot check (HTTP 403, HTML)', 403, '<!DOCTYPE html><html><head><title>Just a moment...</title></head><body>Checking your browser</body></html>', 'away'],
    ['the network\'s own form with HTTP 429', 429, ownForm, 'away'],
    ['the network\'s own form with HTTP 503', 503, ownForm, 'away'],
    ['a page of text with HTTP 200', 200, '<html>maintenance</html>', 'away'],
    ['no answer at all', null, null, 'away'],
    ['the pools, as recorded (HTTP 200)', 200, JSON.stringify(F.pools), 'ok'],
  ]
  // the entry the live suite builds for an answer (its exchange()): the status, and the body parsed where it is JSON
  const entryOf = (status, text) => {
    let parsed
    try {
      parsed = text === null ? undefined : JSON.parse(text)
    } catch {
      parsed = undefined
    }
    return { error: status === null ? new TypeError('Load failed') : null, status: status ?? 0, json: parsed, text: text ?? '' }
  }
  const readings = []
  for (const [label, status, text, want] of ANSWERS) {
    await fresh()
    world.over[0].pools = status === null ? silent : () => new Response(text, { status })
    const e = await rejects(() => xs.xswapMarket('btc', {}, FEE))
    const second = count('pools', 1)
    const wallet = second === 1 && e === null ? 'away' : second === 0 && e === null ? 'ok' : second === 0 && e instanceof xs.XSwapUnavailable ? 'refused' : `neither (${said(e)}, second operator asked ${second} times)`
    readings.push({ label, want, wallet, live: outcome === null ? 'not lifted' : outcome(entryOf(status, text)) })
  }
  // the reading before 2026-12-09 (every 4xx but the stale one a refusal), the stale text kept: these answers tell it apart
  const everyFourHundred = (entry) => {
    if (entry.error !== null) return 'away'
    if (entry.status === 200) return entry.json !== undefined ? 'ok' : 'away'
    if (entry.status === 429 || entry.status < 400 || entry.status >= 500) return 'away'
    return /refusing quote on node with stale state/i.test(String(entry.json?.message ?? '')) ? 'away' : 'refused'
  }
  const oldDiffers = ANSWERS.flatMap(([label, status, text], i) => (everyFourHundred(entryOf(status, text)) === readings[i].wallet ? [] : [label]))
  check(`H8g the live suite's reading of an answer (outcome(), lifted from check-xswaplive.mjs's text and run here) is the wallet's: for an HTML 404, a text 400, a JSON 400 with no code, one whose code is text and the stale-chain 400 both say "no answer" and ask the other server, for the network's own 400 both say "refused" (${ANSWERS.length} answers, with a 403 in the network's form and in a bot check's, a 429 and a 503 in its form, a 200 that isn't JSON, no answer at all and the pools as recorded). The reading of before, every 4xx but the stale one a refusal, differs on five of them: every 4xx that isn't in the network's form`,
    outcome !== null && readings.every((r) => r.wallet === r.want && r.live === r.want) && big(oldDiffers) === big([0, 1, 2, 3, 7].map((i) => ANSWERS[i][0])),
    `${readings.filter((r) => r.wallet !== r.want || r.live !== r.want).map((r) => `${r.label}: wallet ${r.wallet}, live suite ${r.live}, written ${r.want}`).join(' | ') || 'all agree'} | the reading of before differs on: ${oldDiffers.join(', ')}`)
  // A browser that has no deadline to give (no AbortSignal.timeout): the wallet's own timer is the deadline.
  const builtIn = AbortSignal.timeout
  let late
  let lateBody
  let handed = 0
  try {
    AbortSignal.timeout = undefined
    await fresh()
    world.over[0].quote = (params, tail, init) => { if (init?.signal instanceof AbortSignal) handed++; return neverAnswers(params, tail, init) }
    late = await withQuickDeadlines(() => xs.xswapQuote('btc', asset('sol'), 400000n, FEE))
    const lateWaits = [...waitsAsked]
    const lateAsked = [count('quote', 0), count('quote', 1)]
    await fresh()
    // the headers arrive; the rest of the answer never does
    world.over[0].quote = (_params, _tail, init) => ({ status: 200, text: () => neverAnswers(null, null, init) })
    lateBody = await withQuickDeadlines(() => xs.xswapQuote('btc', asset('sol'), 400000n, FEE))
    const bodyWaits = [...waitsAsked]
    check('H8d in a browser with no deadline of its own to give, a request an operator takes and never answers is ended by the wallet\'s own timer, and so is one whose answer starts and never finishes (the timer runs until the whole answer is read): each time the second operator is asked and its quote is the one read. The timer is set for exactly 15 s, one for each request',
      handed === 1 && typeof late?.expected === 'bigint' && late.expected === 310136701n && lateAsked.join() === '1,1' && typeof lateBody?.expected === 'bigint' && lateBody.expected === 310136701n && count('quote', 1) === 1 &&
        lateWaits.join() === '15000,15000' && bodyWaits.join() === '15000,15000',
      `${late instanceof Error ? said(late) : typeof late === 'string' ? late : 'answered'} | ${lateBody instanceof Error ? said(lateBody) : typeof lateBody === 'string' ? lateBody : 'answered'} | ${handed} deadline(s) handed over | timers asked for ${lateWaits.join()} and ${bodyWaits.join()} ms`)
  } finally {
    AbortSignal.timeout = builtIn
  }

  // the wallet's own prices
  const priced = (table) => () => { world.prices = { ...world.prices, ...priceTable(table) } }
  await fresh()
  priced({ doge: 0.125, btc: 121920 })()
  const atCap = await rejects(() => prepare('doge>btc'))
  const h9 = report([
    await no('worth $500.04', priced({ doge: 0.12501, btc: 121920 }), {}, { cls: xs.XSwapRefused, re: /Most per swap is \$500 for now\. This would be about \$500\.04\./ }),
    await no('worth $500.004, which must not read as "about $500.00"', priced({ doge: 0.125001, btc: 121920 }), {}, { cls: xs.XSwapRefused, re: /This would be about \$500\.01\./ }),
    await no('worth $2,000', priced({ doge: 0.5, btc: 487680 }), {}, { cls: xs.XSwapRefused }),
    // 0.0638 × 1e6 is 63799.99999999999 to a float: the price is rounded to the millionth, never cut, so 7,837 DOGE is $500.0006
    await no('7,837 DOGE at $0.0638, worth $500.0006', priced({ doge: 0.0638 }), { amount: 783700000000n }, { cls: xs.XSwapRefused, re: /^Most per swap is \$500 for now\. This would be about \$500\.01\.$/ }),
    await no('no price for the coin sent', () => { delete world.prices[asset('doge').priceSymbol] }),
    await no('no price for the coin wanted', () => { delete world.prices[asset('btc').priceSymbol] }),
    await no('the minimum is worth 86.8% of what is sent', priced({ btc: 42000 }), {}, { cls: xs.XSwapRefused }),
    await no('the least the swap can pay is worth 89.8% of what is sent, though the limit written (a higher figure) is worth 90.2%: the floor is on what arrives', priced({ btc: 43450 }), {}, { cls: xs.XSwapRefused, re: /under 90% of what you['\u2019]d send/ }),
  ])
  check('H9 at most $500 a swap by the wallet\'s own price, and over it the refusal gives the worth rounded up to the cent; exactly $500.00 passes; a price is read to the nearest millionth of a dollar, never cut down by a float\'s error; without a price for either coin, or with a minimum worth under 90% of what is sent, there is no swap',
    atCap === null && h9 === '' && Math.floor(0.0638 * 1e6) === 63799, `${said(atCap)} | ${h9}`)
  await fresh()
  priced({ btc: 50300 })()
  const nearCeiling = await rejects(() => prepare('doge>btc'))
  const h9c = report([
    await no('the quote is worth 105.02% of what is sent', priced({ btc: 50320 }), {}, { cls: xs.XSwapRefused, re: /\$204\.59 for the \$194\.80 you['\u2019]d send.*more than 105%.*Nothing was sent/ }),
    await no('the quote is worth twice what is sent', priced({ btc: 95000 }), {}, { cls: xs.XSwapRefused, re: /more than 105%/ }),
    await no('the first operator doubles what its quote expects (and the fee in it, so the quote still adds up)', () => {
      world.over[0].quote = (params) => { const b = copy(F.quotes['DOGE.DOGE>BTC.BTC fee'].body); return json({ ...b, expected_amount_out: '813156', fees: { ...b.fees, affiliate: '4096', total: '5905' }, expiry: Math.floor(clock / 1000) + 600, memo: `=:b:${params.destination}:0/1/1:t:50` }) }
    }, {}, { cls: xs.XSwapRefused, re: /more than 105%/ }),
  ])
  check('H9c a quote worth more than 105% of what is sent, by the wallet\'s own prices, is not signed for: the limit would be written from it, and a limit the swap can\'t reach sends the coins back less a fee. The refusal gives both figures. At 104.98% the swap is prepared', nearCeiling === null && h9c === '', `${said(nearCeiling)} | ${h9c}`)
  // the price service takes the request and never answers
  await fresh()
  world.pricesHang = true
  const stuck = await withQuickDeadlines(() => prepare('doge>btc'))
  const priceWaits = [...waitsAsked]
  const askedMeanwhile = asked.length
  world.pricesHang = false
  check('H9d a price service that takes the request and never answers doesn\'t hold "Continue" for ever: once the time one request gets is up (15 s, the one wait asked for, exactly) the swap is refused in the usual words for a missing price, and the swap network has been asked nothing',
    refused(stuck, { cls: xs.XSwapRefused, re: /couldn['\u2019]t get a price for DOGE right now/ }) && askedMeanwhile === 0 && priceWaits.join() === '15000',
    `${stuck instanceof Error ? said(stuck) : stuck} | ${askedMeanwhile} asked | waits asked for: ${priceWaits.join()} ms`)
  await fresh()
  check('H9e ...and with the price service answering again, the same swap is prepared', (await rejects(() => prepare('doge>btc'))) === null)
  // Prices read while the device's clock ran ahead, and the clock then set back with the page still open:
  // the price the wallet remembers is from "the future", and is read again, not kept for as long as the
  // clock had been ahead. The cap and the ceiling are then judged by the price as it is now.
  const priceAsks = () => requests.filter((r) => r.url.startsWith(COINBASE)).length
  const setBack = async (change) => {
    await fresh()
    const ahead = clock
    const before = await rejects(() => prepare('doge>btc'))
    let mark = priceAsks()
    clock += 30_000
    const within = await rejects(() => prepare('doge>btc'))
    const keptAMinute = priceAsks() - mark
    clock = ahead - 2 * HOUR
    change()
    mark = priceAsks()
    const after = await rejects(() => prepare('doge>btc'))
    const asks = priceAsks() - mark
    clock = ahead + MINUTE
    return { before, within, keptAMinute, after, asks }
  }
  const overCap = await setBack(priced({ doge: 0.13 }))
  const overCeiling = await setBack(priced({ btc: 50320 }))
  check('H9f prices read while the device\'s clock was ahead are read again once it is set back: a price the wallet remembers from two hours "in the future" is not kept for those two hours. With DOGE now worth $0.13 the swap is refused over the cap at the new price ($520.00), and with Bitcoin now at $50,320 the quote is refused as worth more than 105% at the new price. While the clock runs forward, a price read 30 s before is used as read, with no new request',
    [overCap, overCeiling].every((s) => s.before === null && s.within === null && s.keptAMinute === 0 && s.asks >= 1) &&
      refused(overCap.after, { cls: xs.XSwapRefused, re: /^Most per swap is \$500 for now\. This would be about \$520\.00\.$/ }) && refused(overCeiling.after, { cls: xs.XSwapRefused, re: /\$204\.59 for the \$194\.80 you['\u2019]d send.*more than 105%/ }),
    [overCap, overCeiling].map((s) => `${said(s.before)}; ${s.keptAMinute} asked in the minute; then ${said(s.after)} (${s.asks} price requests)`).join(' | '))
  // How old a remembered price is, told by two clocks (review 3): the device's, which the person can set,
  // and the page's monotonic one (performance.now), which only true time moves and which may stop while the
  // device sleeps. Here the second is this suite's too: `perf` moves only when told, with `truly` moving both.
  // A price is read for one coin at a time, so a read that isn't kept is exactly one request.
  const pricesLib = await import('../src/lib/prices.ts')
  const dogeAsks = () => requests.filter((r) => r.url.startsWith(`${COINBASE}DOGE-`)).length
  const readDoge = async () => {
    const mark = dogeAsks()
    const read = await pricesLib.fetchPrices(['DOGE'])
    return { asks: dogeAsks() - mark, price: read.DOGE }
  }
  const tellReads = (reads) => Object.entries(reads).map(([k, r]) => `${k}: ${r.asks} asked${r.price === undefined ? '' : `, $${r.price}`}`).join('; ')
  let perf = 1_000_000
  const truly = (ms) => {
    clock += ms
    perf += ms
  }
  Object.defineProperty(performance, 'now', { value: () => perf, configurable: true, writable: true })
  try {
    // the line itself: "never one dated after the device's clock" holds to the millisecond, and the minute is a minute
    await fresh()
    truly(10 * MINUTE)
    const edge = {}
    edge['a first read'] = await readDoge()
    priced({ doge: 0.0501 })()
    clock -= 1
    edge['the clock set back 1 ms'] = await readDoge()
    priced({ doge: 0.0502 })()
    clock -= 30_000
    edge['the clock set back 30 s'] = await readDoge()
    priced({ doge: 0.0503 })()
    truly(30_000)
    edge['30 s on'] = await readDoge()
    truly(29_999)
    edge['59.999 s on'] = await readDoge()
    truly(1)
    edge['60 s on'] = await readDoge()
    check('H9g the line is exact: right after a read, the device\'s clock set back by one millisecond, or by 30 seconds (inside the minute a price is kept), reads the price again, one request each time; while true time runs on, the price is kept at 30 s and at 59.999 s and read again at 60 s',
      edge['a first read'].asks === 1 && edge['the clock set back 1 ms'].asks === 1 && edge['the clock set back 1 ms'].price === 0.0501 && edge['the clock set back 30 s'].asks === 1 && edge['the clock set back 30 s'].price === 0.0502 &&
        edge['30 s on'].asks === 0 && edge['30 s on'].price === 0.0502 && edge['59.999 s on'].asks === 0 && edge['60 s on'].asks === 1 && edge['60 s on'].price === 0.0503,
      tellReads(edge))

    // the monotonic clock: a minute of true time with the device's clock back where it was at the read
    await fresh()
    truly(10 * MINUTE)
    const mono = {}
    const readAt = clock
    mono['a first read'] = await readDoge()
    priced({ doge: 0.0505 })()
    perf += MINUTE
    clock = readAt
    mono['a minute later, the device\'s clock set back to the read'] = await readDoge()
    // the device slept two hours: its clock moved, the monotonic one stood still
    truly(10_000)
    mono['10 s on'] = await readDoge()
    // A monotonic age below zero is stale as well (no page's monotonic clock runs back, so this holds the
    // rule as written, "any negative age is stale"; integration, review 3)
    perf -= 20_000
    mono['the monotonic clock 10 s behind the read'] = await readDoge()
    priced({ doge: 0.0506 })()
    clock += 2 * HOUR
    perf += 5
    mono['after two hours asleep'] = await readDoge()
    // No monotonic clock at all: the device's clock alone decides
    Object.defineProperty(performance, 'now', { value: undefined, configurable: true, writable: true })
    await fresh()
    priced({ doge: 0.0507 })()
    const bare = {}
    bare['a first read'] = await readDoge()
    clock += 30_000
    bare['30 s on'] = await readDoge()
    clock += 30_000
    bare['60 s on'] = await readDoge()
    clock -= 1
    bare['set back 1 ms'] = await readDoge()
    Object.defineProperty(performance, 'now', { value: () => perf, configurable: true, writable: true })
    // A clock that ran two hours ahead while a price was read, put right with nothing read meanwhile (the
    // wallet locked): two hours and ten seconds of true time later the device's clock has passed the read by
    // ten seconds, and the price is two hours old. It is read again, and the cap is held to the price of now.
    await fresh()
    truly(10 * MINUTE)
    const ahead = clock
    const whileAhead = await rejects(() => prepare('doge>btc'))
    clock = ahead - 2 * HOUR
    priced({ doge: 0.13 })()
    truly(2 * HOUR + 10_000)
    const mark = priceAsks()
    const caughtUp = await rejects(() => prepare('doge>btc'))
    const caughtUpAsks = priceAsks() - mark
    check('H9h a price is kept only while it is under a minute old by the page\'s monotonic clock too: a minute of true time with the device\'s clock set back to the moment of the read reads it again, and a clock that ran two hours ahead during a read and was put right holds no two-hour-old price once it has caught up (the swap of 4,000 DOGE is refused over the cap at the price of now, $520.00); a device that slept two hours (its monotonic clock stood still) reads it again too, so does a monotonic age below zero, and with no monotonic clock at all the device\'s clock alone decides (kept at 30 s, read again at 60 s and when set back)',
      mono['a first read'].asks === 1 && mono['a minute later, the device\'s clock set back to the read'].asks === 1 && mono['a minute later, the device\'s clock set back to the read'].price === 0.0505 &&
        mono['10 s on'].asks === 0 && mono['the monotonic clock 10 s behind the read'].asks === 1 && mono['the monotonic clock 10 s behind the read'].price === 0.0505 &&
        mono['after two hours asleep'].asks === 1 && mono['after two hours asleep'].price === 0.0506 &&
        bare['a first read'].asks === 1 && bare['30 s on'].asks === 0 && bare['60 s on'].asks === 1 && bare['set back 1 ms'].asks === 1 &&
        whileAhead === null && refused(caughtUp, { cls: xs.XSwapRefused, re: /^Most per swap is \$500 for now\. This would be about \$520\.00\.$/ }) && caughtUpAsks >= 1,
      `${tellReads(mono)} | no monotonic clock: ${tellReads(bare)} | ahead: ${said(whileAhead)}; caught up: ${said(caughtUp)} (${caughtUpAsks} price requests)`)

    // The sparkline's week of prices, kept ten minutes, by the same two clocks. Its service is answered
    // here alone, never by the suite's network: `series` is the first price of the week it gives.
    const suiteFetch = globalThis.fetch
    let series = 100
    let historyAsks = 0
    globalThis.fetch = async (url, init) => {
      if (!String(url).startsWith('https://api.coingecko.com/')) return suiteFetch(url, init)
      historyAsks++
      return json({ prices: [[clock - 2 * DAY, series], [clock - DAY, series + 1], [clock, series + 2]] })
    }
    try {
      const week = async () => {
        const before = historyAsks
        const points = await pricesLib.fetchPriceHistory('LTC')
        return { asks: historyAsks - before, price: points[0]?.p }
      }
      const hist = {}
      truly(30 * MINUTE)
      const at = clock
      hist['a first read'] = await week()
      series = 200
      truly(5 * MINUTE)
      hist['5 min on'] = await week()
      truly(4 * MINUTE + 59_999)
      hist['9 min 59.999 s on'] = await week()
      truly(1)
      hist['10 min on'] = await week()
      series = 300
      clock -= 1
      hist['the clock set back 1 ms'] = await week()
      series = 400
      clock = at - 2 * HOUR
      hist['the clock set back two hours'] = await week()
      series = 500
      const at2 = clock
      perf += 10 * MINUTE
      clock = at2
      hist['ten minutes later, the device\'s clock set back to the read'] = await week()
      check('H9i so is the sparkline\'s week of prices: kept ten minutes as read (at 5 min and 9 min 59.999 s), read again at 10 min, and read again whenever the device\'s clock is set back past the read (by 1 ms or two hours) or ten minutes of true time have passed with that clock set back to the read',
        hist['a first read'].asks === 1 && hist['5 min on'].asks === 0 && hist['5 min on'].price === 100 && hist['9 min 59.999 s on'].asks === 0 && hist['10 min on'].asks === 1 && hist['10 min on'].price === 200 &&
          hist['the clock set back 1 ms'].asks === 1 && hist['the clock set back 1 ms'].price === 300 && hist['the clock set back two hours'].asks === 1 && hist['the clock set back two hours'].price === 400 &&
          hist['ten minutes later, the device\'s clock set back to the read'].asks === 1 && hist['ten minutes later, the device\'s clock set back to the read'].price === 500,
        tellReads(hist))
    } finally {
      globalThis.fetch = suiteFetch
    }
  } finally {
    // the page's own monotonic clock again (Performance.prototype.now)
    delete performance.now
  }
  await fresh()
  priced({ btc: 46235 })()
  const warned = await prepare('doge>btc')
  // the line itself: 406,578 satoshis expected for $194.80 sent is 3.0015% under at $46,474 a Bitcoin, 2.9994% at $46,475
  await fresh()
  priced({ btc: 46474 })()
  const justOver = await prepare('doge>btc')
  await fresh()
  priced({ btc: 46475 })()
  const justUnder = await prepare('doge>btc')
  check('H9b a quote 3.5% worse than the wallet\'s prices is prepared, with the warning set for the screen to show; the line is 3% itself: a hair over it (3.0015%) warns, a hair under it (2.9994%) doesn\'t',
    warned.prices.warn === true && warned.prices.gapBps > 300 && warned.prices.gapBps < 400 && justOver.prices.warn === true && justOver.prices.gapBps === 300 && justUnder.prices.warn === false && justUnder.prices.gapBps === 299 &&
      justOver.expected === 406578n && justUnder.expected === 406578n, `${big(warned.prices)} | ${big(justOver.prices)} | ${big(justUnder.prices)}`)
  // the address in the quote is not the one paid
  await fresh()
  world.inbound = [copy(F.inbound.liquifyEarlier), copy(F.inbound.liquifyEarlier)]
  const otherKey = await prepare('doge>btc')
  check('H10 the quote names one active address and both operators another: the swap is prepared all the same, and pays the wallet\'s own sum from the key the operators named, never the address in the quote; with the two agreeing at once, neither is asked about any single block',
    otherKey.built.toAddress === myVaultAddress('doge', EARLIER) && otherKey.built.toAddress !== F.quotes['DOGE.DOGE>BTC.BTC fee'].body.inbound_address && read(DOGE, otherKey.built.hex).outs[0].address === myVaultAddress('doge', EARLIER) &&
      otherKey.refundCost === BigInt(entry(F.inbound.liquifyEarlier, 'DOGE').outbound_fee) && count('inboundAt') === 0, otherKey.built.toAddress)
  await fresh()
  const w = H_WALLET.doge()
  const few = await rejects(() => prepare('doge>btc', { utxos: [w.utxos[0], { ...w.utxos[1], confirmed: false }, { ...w.utxos[2], confirmed: false }] }))
  check('H11 coins still confirming are not spent on a swap, and the refusal says so', refused(few, { re: /still confirming/i }), said(few))
  await fresh()
  const dearFee = await rejects(() => prepare('btc>ltc', { ownFeeRate: 100n }))
  await fresh()
  const fairFee = await rejects(() => prepare('btc>ltc', { ownFeeRate: 60n }))
  // either side of the line: 69 per vB is 4.93% of 0.004 BTC, 70 per vB 5.005%
  await fresh()
  const under5 = await prepare('btc>ltc', { ownFeeRate: 69n }).catch((e) => e)
  await fresh()
  const over5 = await rejects(() => prepare('btc>ltc', { ownFeeRate: 70n }))
  check('H11b a miner fee over 5% of the amount stops the swap (100 per vB on 0.004 BTC is about 7%); at 60 per vB it goes on; the line is 5% itself: at 69 per vB (4.93%) the swap is prepared, at 70 per vB (5.005%, 0.0002002 BTC) it is refused with both figures',
    refused(dearFee) && fairFee === null && !(under5 instanceof Error) && under5.built.fee * 10000n <= 400000n * 500n && under5.built.fee * 10000n > 400000n * 490n &&
      refused(over5, { re: /^The network fee for this swap would be 0\.0002002 BTC, more than the 0\.0002 BTC a swap of this size may pay\./ }),
    `${said(dearFee)} | ${said(fairFee)} | ${under5 instanceof Error ? said(under5) : `fee ${under5.built.fee}`} | ${said(over5)}`)
  // a data service that names one coin twice
  const twice = async (list) => { await fresh(); return prepare('doge>btc', { utxos: list(H_WALLET.doge().utxos) }).catch((e) => e) }
  const sameTwice = await twice((u) => [...u, { ...u[1] }, { ...u[2] }, { ...u[1] }])
  const spentBy = sameTwice instanceof Error ? [] : read(DOGE, sameTwice.built.hex).raw.inputs.map((i) => `${hex.encode(i.txid)}:${i.index}`)
  const stillComing = await twice((u) => [...u, { ...u[1], confirmed: false }])
  const stillComingFirst = await twice((u) => [{ ...u[1], confirmed: false }, ...u])
  const twoValues = await twice((u) => [...u, { ...u[1], value: u[1].value + 1n }])
  check('H11c a list of coins that names one coin twice is read as the builder reads it, by the builder and by the check of its bytes alike: the same coin twice is one coin (the swap is prepared and spends it once); a copy that says "unconfirmed" makes it unconfirmed, whichever comes first, so the swap is short of confirmed coins and says so; two copies with different values are refused',
    !(sameTwice instanceof Error) && spentBy.length >= 2 && new Set(spentBy).size === spentBy.length && refused(stillComing, { re: /still confirming/i }) && refused(stillComingFirst, { re: /still confirming/i }) &&
      refused(twoValues, { re: /names one coin twice with different details/ }), [sameTwice, stillComing, stillComingFirst, twoValues].map((e) => (e instanceof Error ? said(e) : 'prepared')).join(' | '))
  plainWords('H12')
})

await group('H2b', async () => {
  const cant = { cls: xs.XSwapUnavailable, re: CANT }
  const reach = { cls: xs.XSwapUnavailable, re: /^Couldn['\u2019]t reach the swap network right now\. Nothing was sent; try again in a few minutes\.$/ }
  const pausedFor = (coin) => ({ cls: xs.XSwapUnavailable, re: new RegExp(`^The swap network has paused ${coin} for now\\. Nothing was sent; try again later\\.$`) })
  const TOP = F.lastblock[0].thorchain
  const asNow = () => copy(F.inbound.liquify)
  const asBefore = () => copy(F.inbound.liquifyEarlier)
  const both = (list) => (P) => [{ [P]: list() }, { [P]: list() }]
  // The two operators a block apart, as seen in 1 live round of 60: each names a key that is good in
  // every way, and not the same one. `ahead` is the operator whose height is the higher, by `by` blocks;
  // `atP` says what each will answer about the block of that height.
  const tie = async (ahead, by, atP, extra) => {
    await fresh()
    world.inbound = [asNow(), asBefore()]
    for (const row of world.lastblock[ahead]) row.thorchain = TOP + by
    world.inboundAt = atP(TOP + by)
    extra?.()
    const { result, waits } = await withQuickWaits(() => prepare('doge>btc'))
    const at = asked.filter((r) => r.kind === 'inboundAt')
    return { p: result, waits, asks: at.length, heights: [...new Set(at.map((r) => r.params.height))].join(), times: [0, 1].map((i) => at.filter((r) => r.server === i).length).join(), order: asked.map((r) => r.kind) }
  }
  const pays = (t, key) => !(t.p instanceof Error) && t.p.built.toAddress === myVaultAddress('doge', key) && read(DOGE, t.p.built.hex).outs[0].address === myVaultAddress('doge', key)
  const told = (t) => `${t.p instanceof Error ? said(t.p) : t.p.built.toAddress} (asked ${t.times} at ${t.heights || 'no height'}, ${t.waits} waits)`

  const agree = await tie(1, 1, (P) => { const a = [asBefore(), asBefore()]; entry(a[1], 'DOGE').outbound_fee = '514440999'; return [{ [P]: a[0] }, { [P]: a[1] }] })
  check('H10b the two operators each name a good key and not the same one (they are a block apart): both are then asked for the address list of ONE block, the HIGHER of their two heights, and with both naming the same key for that block the swap is prepared to the wallet\'s own sum from THAT key, with the refund cost those two answers give; each is asked once, nothing waits, and nothing is asked after',
    pays(agree, EARLIER) && agree.p.refundCost === 514440999n && agree.heights === String(TOP + 1) && agree.times === '1,1' && agree.waits === 0 && agree.order.slice(-2).join() === 'inboundAt,inboundAt' &&
      agree.order.filter((k) => k === 'inbound' || k === 'vaults').length === 4, told(agree))
  const firstAhead = await tie(0, 3, both(asNow))
  const level = await tie(0, 0, both(asBefore))
  check('H10c ...the higher height whichever operator has it (here the first, three blocks on; never the lower, which the operator ahead has left behind), and the key is the one both name for that block, here the first operator\'s: neither one\'s first answer is preferred. With the two at the same height, that height',
    pays(firstAhead, NAMED) && firstAhead.heights === String(TOP + 3) && firstAhead.times === '1,1' && pays(level, EARLIER) && level.heights === String(TOP) && level.times === '1,1', `${told(firstAhead)} | ${told(level)}`)
  const stillApart = await tie(1, 1, (P) => [{ [P]: asNow() }, { [P]: asBefore() }])
  const crossed = await tie(1, 1, (P) => [{ [P]: asBefore() }, { [P]: asNow() }])
  check('H10d when they still name different keys for that one block (each the key it named before, as an operator that ignores the block asked about would; or each the other\'s), nothing is paid: "Can\'t confirm where to send this swap right now", after one question each and no waiting',
    refused(stillApart.p, cant) && refused(crossed.p, cant) && stillApart.times === '1,1' && crossed.times === '1,1' && stillApart.waits === 0 && crossed.waits === 0, `${told(stillApart)} | ${told(crossed)}`)
  const never = await tie(1, 1, (P) => [{ [P]: asBefore() }, {}])
  const neither = await tie(1, 1, () => [{}, {}])
  check('H10e an operator that hasn\'t reached the block yet (HTTP 500, as recorded) is asked again after a wait of 1.5 s, three times in all and no more; if it never gets there, nothing is paid',
    refused(never.p, cant) && never.times === '1,3' && never.waits === 2 && refused(neither.p, cant) && neither.times === '3,3' && neither.waits === 4, `${told(never)} | ${told(neither)}`)
  const third = await tie(1, 1, (P) => [{ [P]: asBefore() }, { [P]: (n) => (n < 3 ? NOT_YET() : json(asBefore())) }])
  const second = await tie(0, 2, (P) => [{ [P]: (n) => (n < 2 ? silent() : json(asBefore())) }, { [P]: asBefore() }])
  check('H10f ...and if it gets there on a later try (the third; or the second, after giving no answer at all), the swap is prepared to the key both name for that block',
    pays(third, EARLIER) && third.times === '1,3' && third.waits === 2 && pays(second, EARLIER) && second.times === '2,1' && second.waits === 1 && second.heights === String(TOP + 2), `${told(third)} | ${told(second)}`)
  const saidNo = await tie(1, 1, (P) => [{ [P]: asBefore() }, { [P]: () => json({ code: 3, message: 'invalid request', details: [] }, 400) }])
  check('H10g the network\'s own refusal of that question is an answer and won\'t change: it is not asked for again, and nothing is paid', refused(saidNo.p, cant) && saidNo.times === '1,1' && saidNo.waits === 0, told(saidNo))
  const halts = []
  for (const server of [0, 1]) for (const [chain, coin] of [['DOGE', 'Dogecoin'], ['BTC', 'Bitcoin']]) {
    const t = await tie(1, 1, both(asBefore), () => { entry(world.inbound[server], chain).halted = true })
    if (!refused(t.p, pausedFor(coin)) || t.asks !== 0) halts.push(`${chain} halted, says operator ${server + 1}: ${told(t)}`)
  }
  check('H10h a halt reported by either operator, for the coin sent or the coin wanted, ends it at once in the words for a pause: nobody is asked about any block, though the two also name different keys (4 cases)', halts.length === 0, halts.join(' | '))
  const haltAtP = await tie(1, 1, (P) => { const a = [asBefore(), asBefore()]; entry(a[1], 'BTC').chain_trading_paused = true; return [{ [P]: a[0] }, { [P]: a[1] }] })
  check('H10i the two answers for that block are read whole, as the first two were: a pause in either of them refuses, in the words for a pause', refused(haltAtP.p, pausedFor('Bitcoin')) && haltAtP.times === '1,1', told(haltAtP))
  const flaggedAtP = await tie(1, 1, both(asBefore), () => { world.mimir[1][`COMPROMISEDVAULT-${EARLIER.toUpperCase()}`] = 1 })
  const flaggedOther = await tie(1, 1, both(asBefore), () => { world.mimir[1][`COMPROMISEDVAULT-${NAMED.toUpperCase()}`] = 1 })
  check('H10j the key they agree on for that block is the one held to the network\'s settings: flagged there, it is not paid; a flag against the key only one of them named before stops nothing', refused(flaggedAtP.p, cant) && pays(flaggedOther, EARLIER), `${told(flaggedAtP)} | ${told(flaggedOther)}`)
  const inNoList = thorpub('thorpub', [...AMINO, 2, ...bytes('a key nobody lists', 32)])
  const others = [
    await tie(1, 1, both(asBefore), () => { vaultIn(world.vaults[0], EARLIER).status = 'RetiringVault' }),
    await tie(1, 1, both(asBefore), () => { world.over[0].inbound = silent }),
    await tie(1, 1, both(asBefore), () => { entry(world.inbound[1], 'DOGE').address = stranger(DOGE, 33) }),
    await tie(1, 1, both(asBefore), () => { world.over[1].vaults = () => new Response('bad gateway', { status: 502 }) }),
    await tie(1, 1, both(asBefore), () => { Object.assign(entry(world.inbound[0], 'DOGE'), { pub_key: inNoList, address: myVaultAddress('doge', inNoList) }) }),
    await tie(1, 1, both(asBefore), () => { Object.assign(entry(world.inbound[1], 'DOGE'), { pub_key: inNoList, address: myVaultAddress('doge', inNoList) }) }),
  ]
  check('H10k the second look is for that one case alone. When the first answers fail in any other way (a key one list calls retiring, an operator with no address list or no list of keys, an address that isn\'t the key\'s, a key from either operator that is in no list of keys), nobody is asked about any block and nothing is paid',
    others.every((t) => refused(t.p, cant) && t.asks === 0 && t.waits === 0), others.map(told).join(' | '))

  // the network's settings
  const unpaused = []
  for (const server of [0, 1]) for (const [name, coin] of [['HALTSIGNING', 'Dogecoin'], ['HALTSIGNINGDOGE', 'Dogecoin'], ['HALTSIGNINGBTC', 'Bitcoin'], ['HALTOUTBOUND', 'Dogecoin'], ['HALTOUTBOUNDDOGE', 'Dogecoin'], ['HALTOUTBOUNDBTC', 'Bitcoin']]) {
    await fresh()
    world.mimir[server][name] = 1
    const e = await rejects(() => prepare('doge>btc'))
    if (!refused(e, pausedFor(coin)) || count('quote') !== 0 || count('vaults') !== 0 || count('inbound') !== 0) unpaused.push(`${name} from operator ${server + 1}: ${said(e)}`)
  }
  check('H31 a pause of payouts in the network\'s settings stops a swap from Dogecoin to Bitcoin whichever operator reports it: of all signing, of Dogecoin\'s (a refund is a payout there) or of Bitcoin\'s, and the same three under the name the network\'s next version uses (12 cases). The refusal names the coin, and comes before a quote is asked for or anything is asked about where to send',
    unpaused.length === 0, unpaused.slice(0, 3).join(' | '))
  await fresh()
  for (const m of world.mimir) Object.assign(m, { HALTETHSIGNING: 1, HALTTRRONTRADING: 1, HALTBTCHAIN: 1, HALTDOGECHAIN: 1, HALTBTCTRADING: 1, HALTDOGETRADING: 1, HALTSIGNINGLTC: 1, HALTOUTBOUNDSOL: 1, HALTSIGNINGDOG: 1, HALTSIGNINGBTCX: 1 })
  const decoyed = await rejects(() => prepare('doge>btc'))
  check('H31b ...and nothing else in the settings does: the three names one letter off (HALTETHSIGNING, HALTTRRONTRADING, HALTBTCHAIN), the trading and chain halts (the address lists carry those, and say "running"), a pause on a network this swap doesn\'t touch, and names a letter short or long all set to 1, the swap is prepared; so it is with the settings as recorded, which hold a flag against a key nobody names and a number too large to read exactly',
    decoyed === null && Object.keys(F.mimir.liquify).some((k) => k.startsWith('COMPROMISEDVAULT-')) && !Number.isSafeInteger(F.mimir.keplr.MAXRUNESUPPLY), said(decoyed))
  const oneSilent = []
  for (const server of [0, 1]) {
    await fresh()
    world.over[server].mimir = silent
    const e = await rejects(() => prepare('doge>btc'))
    if (e !== null) oneSilent.push(`operator ${server + 1} silent: ${said(e)}`)
  }
  await fresh()
  world.over[0].mimir = silent
  world.mimir[1].HALTSIGNINGBTC = 1
  const otherSays = await rejects(() => prepare('doge>btc'))
  const noSettings = []
  for (const [label, how] of [['both silent', silent], ['both failing (HTTP 503)', () => new Response('unavailable', { status: 503 })], ['both answering with a list', () => json([])], ['both answering with a line of text', () => json('ok')]]) {
    await fresh()
    for (const o of world.over) o.mimir = how
    const e = await rejects(() => prepare('doge>btc'))
    if (!refused(e, reach) || count('quote') !== 0 || count('vaults') !== 0) noSettings.push(`${label}: ${said(e)}`)
  }
  check('H31c the settings are asked of both operators and one answer is enough to go on, the other\'s pause included; with no settings from either (silent, failing, or an answer that is no list of settings) there is no swap: "couldn\'t reach the swap network", before any quote',
    oneSilent.length === 0 && refused(otherSays, pausedFor('Bitcoin')) && noSettings.length === 0, [...oneSilent, said(otherSays), ...noSettings].join(' | '))
  const paidAnyway = []
  for (const [name, server] of [[`COMPROMISEDVAULT-${NAMED.toUpperCase()}`, 0], [`COMPROMISEDVAULT-${NAMED.toUpperCase()}`, 1], [`SOLVENCYHALTVAULT-${NAMED.toUpperCase()}-DOGE`, 1], [`SOLVENCYHALTVAULT-${NAMED.toUpperCase()}-ETH`, 0]]) {
    await fresh()
    world.mimir[server][name] = 1
    const e = await rejects(() => prepare('doge>btc'))
    if (!refused(e, cant)) paidAnyway.push(`${name.split('-')[0]} from operator ${server + 1}: ${said(e)}`)
  }
  await fresh()
  world.mimir[0][`COMPROMISEDVAULT-${EARLIER.toUpperCase()}`] = 1
  world.mimir[1][`SOLVENCYHALTVAULT-${EARLIER.toUpperCase()}-DOGE`] = 1
  const flagElsewhere = await rejects(() => prepare('doge>btc'))
  check('H31d the key both operators name is not paid when either one\'s settings mark it compromised, or halted for insolvency on any network: "Can\'t confirm where to send this swap right now" (the list of keys goes on calling such a key active); a mark against another key stops nothing',
    paidAnyway.length === 0 && flagElsewhere === null, [...paidAnyway, said(flagElsewhere)].join(' | '))

  // the least amount, held once more just before anything is signed
  const AMOUNT = H_ASK['doge>btc'].amount
  const withDust = async (dusts) => {
    await fresh()
    dusts.forEach((d, i) => { if (d !== null) entry(world.inbound[i], 'DOGE').dust_threshold = String(d) })
    return rejects(() => prepare('doge>btc'))
  }
  const least = { cls: xs.XSwapRefused, re: /^The least you can swap right now is 4000\.00000001 DOGE\.$/ }
  const cantNow = { cls: xs.XSwapUnavailable, re: /^Dogecoin can['\u2019]t be swapped right now: the least the swap network would take is worth more than the \$500 this wallet allows per swap\. Nothing was sent; try again later\.$/ }
  const dustBoth = await withDust([AMOUNT, AMOUNT])
  const dustFirst = await withDust([AMOUNT, null])
  const dustSecond = await withDust([null, AMOUNT])
  const dustUnder = await withDust([AMOUNT - 1n, AMOUNT - 1n])
  const dustAbsurd = await withDust([null, 2000000000000n])
  check('H1j the least amount is held again after the address lists are in, to the LARGEST dust figure either operator\'s list gives: with the quote saying 1 DOGE and one list (either) saying 4,000, a swap of 4,000 DOGE is refused with the figure, and one unit under that it is prepared; a figure worth more than the $500 cap is not passed on as advice',
    refused(dustBoth, least) && refused(dustFirst, least) && refused(dustSecond, least) && dustUnder === null && refused(dustAbsurd, cantNow) && F.quotes['DOGE.DOGE>BTC.BTC fee'].body.dust_threshold === '100000000',
    [dustBoth, dustFirst, dustSecond, dustUnder, dustAbsurd].map(said).join(' | '))
  const underMin = (figure) => () => new Response(JSON.stringify({ code: 3, message: `amount less than min swap amount (recommended_min_amount_in: ${figure}): invalid request`, details: [] }), { status: 400 })
  await fresh()
  world.over[0].quote = underMin(500000000000n)
  const minFair = await rejects(() => prepare('doge>btc'))
  await fresh()
  world.over[0].quote = underMin(2000000000000n)
  const minAbsurd = await rejects(() => prepare('doge>btc'))
  await fresh()
  world.over[0].quote = underMin(2000000000000n)
  const formPriced = await rejects(() => xs.xswapQuote('doge', asset('btc'), AMOUNT, FEE, priceTable(PRICES)))
  const formUnpriced = await rejects(() => xs.xswapQuote('doge', asset('btc'), AMOUNT, FEE))
  await fresh()
  world.over[0].quote = async (params) => json({ ...(await quoteFor(params, clock).json()), recommended_min_amount_in: '2000000000000' })
  const quotedAbsurd = await rejects(() => prepare('doge>btc'))
  check('H1k the network\'s own refusal "less than the minimum", in its recorded form, is passed on with its figure (5,000 DOGE, about $243) but not when the figure is worth more than the cap (20,000 DOGE, about $974): then the coin "can\'t be swapped right now". The form\'s quote says the same when it is given the wallet\'s prices, and the plain figure when it is not; and so does a quote that is answered, with such a figure in it as its smallest amount',
    refused(minFair, { cls: xs.XSwapRefused, re: /^The least you can swap right now is 5000 DOGE\.$/ }) && refused(minAbsurd, cantNow) && refused(formPriced, cantNow) && refused(formUnpriced, { cls: xs.XSwapRefused, re: /^The least you can swap right now is 20000 DOGE\.$/ }) &&
      refused(quotedAbsurd, cantNow) && /recommended_min_amount_in: \d+\)/.test(F.quotes['under the minimum: BTC.BTC>TRON.USDT fee'].text), [minFair, minAbsurd, formPriced, formUnpriced, quotedAbsurd].map(said).join(' | '))

  // the miner fee rate: the smaller of the network's two figures
  const rated = async (listRates, quoteRate) => {
    await fresh()
    listRates.forEach((r, i) => { if (r !== null) entry(world.inbound[i], 'LTC').gas_rate = String(r) })
    if (quoteRate !== null) world.over[0].quote = async (params) => json({ ...(await quoteFor(params, clock).json()), recommended_gas_rate: String(quoteRate) })
    return prepare('ltc>btc').catch((e) => e)
  }
  const at = (p, rate) => { const due = BigInt(p.built?.vbytes ?? 0) * rate; return !(p instanceof Error) && (p.built.fee >= due ? p.built.fee - due : due - p.built.fee) <= 2n * rate }
  const listsHigh = await rated([1000, 1000], null)
  const quoteHigh = await rated([null, null], 900)
  const oneListHigh = await rated([1000, null], 900)
  const otherListHigh = await rated([null, 1000], 900)
  const allHigh = await rated([1000, 1000], 900)
  const allLow = await rated([1, 1], 1)
  check('H1m the network gives a fee rate in two places, its address lists and its quote, and the SMALLER decides, so no one answer can raise the rate alone: with Litecoin\'s own rate at 20, lists saying 1000 leave the quote\'s 25; a quote saying 900 leaves the lists\' 36; one list saying 1000 changes nothing; with every answer high the rate stops at three times the wallet\'s own, 60; with every answer low it is the wallet\'s 20',
    at(listsHigh, 25n) && at(quoteHigh, 36n) && at(oneListHigh, 36n) && at(otherListHigh, 36n) && at(allHigh, 60n) && at(allLow, 20n),
    [listsHigh, quoteHigh, oneListHigh, otherListHigh, allHigh, allLow].map((x) => (x instanceof Error ? said(x) : `${x.built.fee}/${x.built.vbytes}`)).join(' | '))

  // the review's clock
  await fresh()
  const began = clock
  world.onAsk = (kind, i) => {
    if (kind === 'pools') clock += 40_000
    if (kind === 'quote') clock += 30_000
    if (kind === 'vaults' && i === 1) clock += 10_000
  }
  const slowEarly = await prepare('doge>btc').catch((e) => e)
  const whereAt = asked.filter((r) => r.kind === 'vaults' || r.kind === 'inbound').map((r) => r.at)
  check('H32 a review\'s minute counts from the moment the wallet starts asking where to send the swap, the last thing it asks, and from no earlier and no later: with the pools taking 40 s, the quote 30 s and the last answers 10 s, the swap is prepared, its time is the moment after the quote (70 s in), not the start and not the end (80 s in), and it runs out a minute after that',
    !(slowEarly instanceof Error) && slowEarly.at === began + 70_000 && Math.min(...whereAt) === began + 70_000 && slowEarly.goodUntil === began + 130_000 && clock === began + 80_000 && cfg.XSWAP_REVIEW_MAX_AGE_MS === 60_000,
    slowEarly instanceof Error ? said(slowEarly) : `at +${slowEarly.at - began}, good until +${slowEarly.goodUntil - began}, returned at +${clock - began}`)
  await fresh()
  world.onAsk = (kind, i) => { if (kind === 'vaults' && i === 1) clock += 30_000 }
  const halfLeft = await rejects(() => prepare('doge>btc'))
  await fresh()
  world.onAsk = (kind, i) => { if (kind === 'inbound' && i === 0) clock += 30_001 }
  const lessLeft = await rejects(() => prepare('doge>btc'))
  check('H32b a review must reach the screen with at least half its minute left: when the last answers took 30 s it is prepared, and when they took a thousandth of a second more there is no review: "The swap network is answering slowly. Nothing was sent. Try again."',
    halfLeft === null && refused(lessLeft, { cls: xs.XSwapUnavailable, re: /^The swap network is answering slowly\. Nothing was sent\. Try again\.$/ }) && cfg.XSWAP_REVIEW_MIN_LEFT_MS === 30_000, `${said(halfLeft)} | ${said(lessLeft)}`)
  await fresh()
  world.onAsk = (kind, i) => { if (kind === 'inbound' && i === 1) clock -= 5_000 }
  const setBack = await rejects(() => prepare('doge>btc'))
  check('H32c a clock set back while the swap was being prepared gives a review whose age can\'t be told: it counts as too old, never as fresh, and there is no review',
    refused(setBack, { cls: xs.XSwapUnavailable, re: /^This device['\u2019]s clock changed while the swap was being prepared\. Nothing was sent\. Try again\.$/ }), said(setBack))
  check('H32d the age of a review, as the wallet reads it: the time since it began asking where to send; and a time BEFORE that is not a small age but one past every limit',
    xs.xswapReviewAge({ at: 1000 }, 1000) === 0 && xs.xswapReviewAge({ at: 1000 }, 61000) === 60000 && xs.xswapReviewAge({ at: 1000 }, 999) === Infinity && xs.xswapReviewAge({ at: 1000 }, -5) === Infinity &&
      !(xs.xswapReviewAge({ at: 1000 }, 999) <= cfg.XSWAP_REVIEW_MAX_AGE_MS))
  // the wallet locks while it is asking where to send the swap, after every earlier check has passed
  await fresh()
  world.onAsk = (kind, i) => { if (kind === 'vaults' && i === 1) sec.lockSecureStore() }
  const lockedMeanwhile = await rejects(() => prepare('doge>btc'))
  await fresh()
  check('H32e a wallet locked while the swap was being prepared (here while it asked where to send it, the last thing it asks) gets no review: "The wallet has been locked since this swap was started. Start the swap again."',
    refused(lockedMeanwhile, { cls: xs.XSwapRefused, re: /^The wallet has been locked since this swap was started\. Start the swap again\.$/ }), said(lockedMeanwhile))
  plainWords('H33')
})

await group('H3', async () => {
  // sending: the record first, then the network
  await fresh()
  const p = await prepare('doge>btc')
  const vault = p.built.toAddress
  let atBroadcast = null
  const sentHex = []
  const txid = await xs.sendXSwap(p, client(async (h) => {
    sentHex.push(h)
    const row = xlog.findXSwap('doge', p.built.txid)
    atBroadcast = { row: row?.state, inStorage: store.has(KEY), stored: await xlog.xswapsStored(), pending: pendingUtxo('doge').filter((x) => x.txid === p.built.txid) }
    return p.built.txid
  }), DOGE)
  await settle()
  check('H13 when the bytes go out the record is already made AND already in storage, and the attempt is in the in-flight ledger, marked as a swap from the seed account',
    txid === p.built.txid && sentHex.join() === p.built.hex && atBroadcast?.row === 'sent' && atBroadcast.inStorage === true && atBroadcast.stored === true && atBroadcast.pending.length === 1 &&
      atBroadcast.pending[0].swap === true && atBroadcast.pending[0].account === 'seed' && atBroadcast.pending[0].to === vault, big(atBroadcast))
  const row = xlog.findXSwap('doge', txid)
  check('H14 the record holds what was signed and nothing else: the coin, the amount, the receiving address, what to expect, the minimum, the instruction, the address paid, where a refund goes',
    row?.state === 'sent' && row.from === 'doge' && row.amount === 400000000000n && row.to === 'btc' && row.toAddress === VEC.btc && row.expected === p.expected && row.minimum === p.minimum && row.memo === p.built.memo &&
      row.vault === vault && row.refundAddress === p.built.refundAddress && row.ts === clock && row.outId === undefined && row.refundId === undefined && xlog.xswaps().length === 1, big(row))
  const held = await utxoInFlightBlock('doge', async () => false, 'seed')
  check('H15 the swap network\'s address never reaches the send log (it is not someone the user chose to pay), and the deposit holds back a second send like any other for half an hour',
    !sentToAddresses('doge').includes(vault) && sentToAddresses('doge').length === 0 && held !== null && held.entry.txid === txid && pendingUtxo('doge')[0]?.swap === true, `${sentToAddresses('doge').length} in the send log`)
  await relock()
  check('H15b ...and the record is there after a lock', xlog.findXSwap('doge', txid)?.minimum === p.minimum)

  // a refusal: nothing was sent, so nothing is kept
  await fresh()
  const p2 = await prepare('btc>ltc')
  const no = await rejects(() => xs.sendXSwap(p2, client(async () => { throw new Error(REFUSES) }), BTC))
  await pause(80)
  check('H16 when the coin\'s network refuses the transaction outright, the swap is refused, the record is dropped and so is the in-flight entry: nothing was sent, nothing waits',
    no instanceof UtxoBroadcastError && no.definite === true && xlog.findXSwap('btc', p2.built.txid) === undefined && xlog.xswaps().length === 0 && pendingUtxo('btc').length === 0 && sentToAddresses('btc').length === 0, said(no))
  await relock()
  check('H16b ...in storage too', xlog.xswaps().length === 0)

  // no answer: it may have gone out
  await fresh()
  const p3 = await prepare('ltc>btc')
  const lost = await rejects(() => xs.sendXSwap(p3, client(async () => { throw new Error(NO_ANSWER) }), LTC))
  await pause(80)
  const kept = xlog.findXSwap('ltc', p3.built.txid)
  const pend = pendingUtxo('ltc')
  check('H17 when the answer is lost the swap may have gone out: the record stays, the in-flight entry stays and is marked as unanswered, and still nothing is in the send log',
    lost instanceof UtxoBroadcastError && lost.definite === false && kept?.state === 'sent' && pend.length === 1 && pend[0].txid === p3.built.txid && pend[0].failed === true && pend[0].swap === true && sentToAddresses('ltc').length === 0, said(lost))
  clock += 3 * MINUTE
  const again = []
  const retried = await rejects(() => xs.sendXSwap(p3, client(async (h) => { again.push(h); return p3.built.txid }), LTC))
  await pause(80)
  check('H18 Retry, three minutes later, sends the SAME bytes: it is not stopped by the review\'s age or by the record already there, it leaves one record and one in-flight entry, no longer marked unanswered, and nothing in the send log',
    retried === null && again.join() === p3.built.hex && xlog.xswaps().length === 1 && xlog.findXSwap('ltc', p3.built.txid)?.state === 'sent' && pendingUtxo('ltc').length === 1 && pendingUtxo('ltc')[0].failed !== true &&
      pendingUtxo('ltc')[0].swap === true && sentToAddresses('ltc').length === 0, said(retried))
  // a retry the network refuses says nothing about the first try
  await fresh()
  const p4 = await prepare('btc>ltc')
  await rejects(() => xs.sendXSwap(p4, client(async () => { throw new Error(NO_ANSWER) }), BTC))
  const second = await rejects(() => xs.sendXSwap(p4, client(async () => { throw new Error(REFUSES) }), BTC))
  await pause(80)
  check('H18b a Retry the network refuses is about the retry, not the first try: the record and the in-flight entry stay', second instanceof UtxoBroadcastError && second.definite === false && xlog.findXSwap('btc', p4.built.txid)?.state === 'sent' && pendingUtxo('btc')[0]?.failed === true, said(second))
  // only a refusal of the FIRST try takes the record back: a swap that went out keeps it, whatever a later try is told
  await fresh()
  const p5 = await prepare('btc>ltc')
  const wentOut = await rejects(() => xs.sendXSwap(p5, client(async () => p5.built.txid), BTC))
  await settle()
  const later = await rejects(() => xs.sendXSwap(p5, client(async () => { throw new Error(REFUSES) }), BTC))
  await pause(80)
  check('H18c a swap that went out keeps its record when the same bytes, sent once more, are refused outright: the record is dropped only when the first try was the one refused',
    wentOut === null && later instanceof UtxoBroadcastError && xlog.findXSwap('btc', p5.built.txid)?.state === 'sent' && xlog.xswaps().length === 1 && sentToAddresses('btc').length === 0, `${said(wentOut)} | ${said(later)} | row ${xlog.findXSwap('btc', p5.built.txid)?.state ?? 'none'}`)
  const stays = pendingUtxo('btc')
  check('H18c2 ...and that refusal is told as a later try\'s: it is not "definite", it never says "Nothing was sent", and the in-flight entry stays, marked unanswered, so the next send waits until the wallet can tell',
    later instanceof UtxoBroadcastError && later.definite === false && !/nothing was sent/i.test(said(later)) && stays.length === 1 && stays[0].txid === p5.built.txid && stays[0].failed === true && stays[0].swap === true && stays[0].account === 'seed',
    `${said(later)} | ${stays.length} in flight${stays[0]?.failed === true ? ', unanswered' : ''}`)
  await relock()
  check('H18d ...in storage too', xlog.findXSwap('btc', p5.built.txid)?.state === 'sent')
  // the same second try, when the network says it already has the transaction
  await fresh()
  const p6 = await prepare('btc>ltc')
  await rejects(() => xs.sendXSwap(p6, client(async () => p6.built.txid), BTC))
  const has = await rejects(() => xs.sendXSwap(p6, client(async () => { throw new Error('mempool.space: sendrawtransaction RPC error: {"code":-27,"message":"Transaction already in block chain"}') }), BTC))
  await pause(80)
  check('H18e a later try the network already has is a success: one record, and one in-flight entry that is an ordinary attempt again (not marked unanswered)',
    has === null && xlog.xswaps().length === 1 && xlog.findXSwap('btc', p6.built.txid)?.state === 'sent' && pendingUtxo('btc').length === 1 && pendingUtxo('btc')[0].failed !== true && pendingUtxo('btc')[0].swap === true && sentToAddresses('btc').length === 0, said(has))
  // the first try's answer was lost, the network then showed it, and the user was told it "went through after all" and dismissed that: its in-flight entry is gone
  await fresh()
  const p7 = await prepare('ltc>btc')
  await rejects(() => xs.sendXSwap(p7, client(async () => { throw new Error(NO_ANSWER) }), LTC))
  const { dismissLanded } = await import('../src/lib/pending.ts')
  const landed = await utxoInFlightBlock('ltc', async () => true, 'seed')
  if (landed) await dismissLanded(landed.entry)
  const left = pendingUtxo('ltc').length
  const stale = await rejects(() => xs.sendXSwap(p7, client(async () => { throw new Error(REFUSES) }), LTC))
  await pause(80)
  check('H18f Retry pressed after that, and refused, is still a later try: the swap\'s record stays, nothing says "Nothing was sent", and the in-flight entry is back, marked unanswered',
    landed?.reason === 'landed' && left === 0 && stale instanceof UtxoBroadcastError && stale.definite === false && !/nothing was sent/i.test(said(stale)) && xlog.findXSwap('ltc', p7.built.txid)?.state === 'sent' &&
      pendingUtxo('ltc').length === 1 && pendingUtxo('ltc')[0].failed === true && pendingUtxo('ltc')[0].swap === true && sentToAddresses('ltc').length === 0,
    `${landed?.reason ?? 'no block'}, ${left} left | ${said(stale)} | row ${xlog.findXSwap('ltc', p7.built.txid)?.state ?? 'none'}`)

  // The data service's answer to a broadcast is its own word, and only the id
  // of the bytes signed is a yes: the record, the status check and the screen
  // (which looks the record up by the id it is handed, and offers it to copy)
  // all use that one. Any other answer with a 200 says nothing of the swap
  // (review 2026-12-24): it read as "Swap sent" until then.
  const CLAIM = 'Transaction accepted; see https://example.invalid/claim to speed it up'
  const idSaid = {}
  const unclearOf = (p, from, got) => {
    const flight = pendingUtxo(from).find((x) => x.txid === p.built.txid)
    return {
      ok: got instanceof UtxoBroadcastError && got.definite === false && /can't tell whether the network has it/.test(got.message) && !/claim|abab|cdcd/.test(got.message) &&
        xlog.findXSwap(from, p.built.txid)?.state === 'sent' && flight?.failed === true && flight.swap === true,
      row: xlog.findXSwap(from, p.built.txid)?.state ?? 'none', failed: flight?.failed ?? 'no entry', got: got instanceof Error ? said(got) : got,
    }
  }
  for (const [label, answer] of [['another id', 'ab'.repeat(32)], ['a line of text', CLAIM]]) {
    await fresh()
    const p = await prepare('btc>ltc')
    const got = await xs.sendXSwap(p, client(async () => answer), BTC).then((v) => v, (e) => e)
    await settle()
    idSaid[label] = unclearOf(p, 'btc', got)
  }
  await fresh()
  const p8 = await prepare('ltc>btc')
  await rejects(() => xs.sendXSwap(p8, client(async () => { throw new Error(NO_ANSWER) }), LTC))
  clock += 2 * MINUTE
  const retriedAs = await xs.sendXSwap(p8, client(async () => 'cd'.repeat(32)), LTC).then((v) => v, (e) => e)
  await pause(80)
  idSaid.Retry = unclearOf(p8, 'ltc', retriedAs)
  check('H13b answered with another id, or with a line of text, on a first try and on a Retry, a swap isn\'t called sent: the wallet can\'t tell, the swap\'s record stays "sent" (so it is followed) and its in-flight entry is marked unanswered, and none of the service\'s text is shown',
    Object.values(idSaid).every((r) => r.ok), big(idSaid))
  clock += 1 * MINUTE
  const inCapitals = await xs.sendXSwap(p8, client(async () => `${p8.built.txid.toUpperCase()}\n`), LTC).then((v) => v, (e) => e)
  await pause(80)
  check('H13c ...while its own id is a yes, in capitals or with a line end too, and what a send resolves is the id of the bytes signed, under which the record is found',
    inCapitals === p8.built.txid && xlog.findXSwap('ltc', inCapitals)?.state === 'sent' && pendingUtxo('ltc').every((x) => x.failed !== true), said(inCapitals))

  // what stops a send before anything goes out
  const stopped = async (label, between) => {
    await fresh()
    const prepared = await prepare('doge>btc')
    let went = 0
    const undo = await between(prepared)
    const e = await rejects(() => xs.sendXSwap(prepared, client(async () => { went++; return prepared.built.txid }), DOGE))
    undo?.()
    await pause(80)
    const left = xlog.findXSwap('doge', prepared.built.txid)
    return refused(e) && went === 0 && left === undefined && pendingUtxo('doge').length === 0 ? null : `${label}: ${e === null ? 'sent' : said(e)}, ${went} broadcasts, row ${left?.state ?? 'none'}, ${pendingUtxo('doge').length} in flight`
  }
  const h19 = [
    await stopped('a review 61 seconds old', async () => { clock += 61_000 }),
    await stopped('a lock and unlock since the review', async () => { await relock() }),
    await stopped('a browser that refuses to store the record', async () => {
      const realSet = globalThis.localStorage.setItem
      globalThis.localStorage.setItem = (k, v) => { if (k === KEY) throw new Error('QuotaExceededError'); store.set(k, String(v)) }
      return () => { globalThis.localStorage.setItem = realSet }
    }),
  ].filter((x) => x !== null)
  check('H19 a review over a minute old, a lock since it was made, or a browser that can\'t store the record: refused before anything is sent, with no record and no in-flight entry left behind', h19.length === 0, h19.join(' | '))
  await fresh()
  const young = await prepare('doge>btc')
  clock += 59_000
  check('H19b a review 59 seconds old is still sent', (await rejects(() => xs.sendXSwap(young, client(async () => young.built.txid), DOGE))) === null)
  // Confirm pressed twice: two sends of one swap under way at the same moment
  await fresh()
  const twin = await prepare('doge>btc')
  let outs = 0
  const pair = await Promise.allSettled([0, 1].map(() => xs.sendXSwap(twin, client(async () => { outs++; await pause(30); return twin.built.txid }), DOGE)))
  await settle()
  check('H19c two sends of one swap at the same moment are one send: the bytes go out once, both are told its id, and there is one record and one in-flight entry',
    pair.every((r) => r.status === 'fulfilled' && r.value === twin.built.txid) && outs === 1 && xlog.xswaps().length === 1 && xlog.findXSwap('doge', twin.built.txid)?.state === 'sent' && pendingUtxo('doge').length === 1,
    `${pair.map((r) => r.status).join()}, ${outs} broadcasts, ${xlog.xswaps().length} records`)
  await fresh()
  const unkept = await prepare('doge>btc')
  const realSet = globalThis.localStorage.setItem
  globalThis.localStorage.setItem = (k, v) => { if (k === KEY) throw new Error('QuotaExceededError'); store.set(k, String(v)) }
  let slipped = 0
  const none = await Promise.allSettled([0, 1].map(() => xs.sendXSwap(unkept, client(async () => { slipped++; return unkept.built.txid }), DOGE)))
  globalThis.localStorage.setItem = realSet
  await pause(80)
  check('H19d ...and in a browser that can\'t store the record neither of them goes out: the second doesn\'t take the first one\'s unstored record for a stored one',
    none.every((r) => r.status === 'rejected' && refused(r.reason)) && slipped === 0 && xlog.findXSwap('doge', unkept.built.txid) === undefined && pendingUtxo('doge').length === 0,
    `${none.map((r) => (r.status === 'rejected' ? said(r.reason) : 'sent')).join(' | ')}, ${slipped} broadcasts, row ${xlog.findXSwap('doge', unkept.built.txid)?.state ?? 'none'}`)

  // Another window's payment, started while this window's swap was being reviewed (2026-12-09). The form's
  // in-flight check ran before the scan the swap was built from, and nothing has scanned since, so a try of
  // the seed account on the same chain from the last half hour may spend the swap's coins: a first Confirm
  // is refused, whether or not the network shows that payment, and asks no one about it. The words say
  // "recently" (review 3): the same refusal stops a swap not found that a fresh review built again (H19g).
  const PAID_MEANWHILE = /^Another payment from this wallet was started recently and may spend the same coins\. The swap wasn['\u2019]t sent; review it again\.$/
  // The same refusal of a swap not found, reviewed again (H19g): of that swap no screen says "not sent",
  // since its earlier try may still go out, so these words speak of this try alone (integration, review 3).
  const PAID_MEANWHILE_LOST = /^Another payment from this wallet was started recently and may spend the same coins, so the wallet didn['\u2019]t send this swap again\. Review the swap again to send it\. If it did go out after all, the swap network['\u2019]s tracker shows where it stands\.$/
  const OTHER_PAYMENT = txidOf('another window\'s payment')
  const otherWindowPays = (entry) => asOther(async (o) => {
    await o.refreshSecure('pending')
    o.secureSet('pending', [...(o.secureGet('pending') ?? []), { kind: 'utxo', chainId: 'btc', txid: OTHER_PAYMENT, to: stranger(BTC, 40), ts: clock, account: 'seed', ...entry }])
    await o.securePersisted('pending')
  })
  // `entry` is what the other window's ledger entry has that a seed payment made 20 s into the review hasn't (or a function of the swap giving that)
  const confirmAfter = async (entry) => {
    await fresh()
    const p = await prepare('btc>ltc')
    clock += 20_000
    await otherWindowPays(typeof entry === 'function' ? entry(p) : entry)
    let outs = 0
    const seen = []
    const e = await rejects(() => xs.sendXSwap(p, client(async () => { outs++; return p.built.txid }, async (id) => { seen.push(id); return false }), BTC))
    await pause(80)
    await xlog.syncXSwaps()
    return { e, outs, asks: seen.length, row: xlog.findXSwap('btc', p.built.txid)?.state ?? 'none', rows: xlog.xswaps().length, written: store.has(KEY), ledger: pendingUtxo('btc').map((x) => x.txid).join() }
  }
  const tell19 = (r) => `${r.e === null ? 'sent' : said(r.e).slice(0, 50)}, ${r.outs} out, ${r.asks} asked, row ${r.row}${r.written ? ', list written' : ''}`
  const stoppedBy = {
    'a payment of the seed account': await confirmAfter({}),
    'one recorded by an older build, which names no account': await confirmAfter({ account: undefined }),
    'one a second short of half an hour old': await confirmAfter(() => ({ ts: clock - 30 * MINUTE + 1000 })),
    'one as old whose broadcast got no answer': await confirmAfter(() => ({ ts: clock - 30 * MINUTE + 1000, failed: true })),
  }
  check('H19e another window\'s payment from the same account, recorded in the in-flight ledger while this window\'s swap was being reviewed, stops a first Confirm before anything is written: "Another payment from this wallet was started recently and may spend the same coins. The swap wasn\'t sent; review it again." Nothing is recorded, no list is written, nothing goes out, and nobody is asked whether that payment shows; so it is with an entry that names no account, and with one a second short of the half-hour hold, answered or not',
    Object.values(stoppedBy).every((r) => refused(r.e, { cls: xs.XSwapRefused, re: PAID_MEANWHILE }) && r.outs === 0 && r.asks === 0 && r.row === 'none' && r.rows === 0 && !r.written && r.ledger === OTHER_PAYMENT),
    Object.entries(stoppedBy).map(([k, r]) => `${k}: ${tell19(r)}`).join(' | '))
  const notCounted = {
    'these very bytes, with no swap mark and the id in capitals': await confirmAfter((p) => ({ txid: p.built.txid.toUpperCase() })),
    'a payment exactly half an hour old': await confirmAfter(() => ({ ts: clock - 30 * MINUTE })),
    // the ledger keeps a try whose broadcast got no answer for a day; past the half hour it holds nothing back here either
    'a payment exactly half an hour old whose broadcast got no answer': await confirmAfter(() => ({ ts: clock - 30 * MINUTE, failed: true })),
    'one six hours old whose broadcast got no answer': await confirmAfter(() => ({ ts: clock - 6 * HOUR, failed: true })),
    'a payment on another chain': await confirmAfter({ chainId: 'ltc', to: stranger(LTC, 40) }),
    'a payment from a Ledger account': await confirmAfter({ account: 'ledger:btc:0123456789abcdef' }),
  }
  check('H19f ...and nothing else counts: the swap\'s own transaction (in either case of letters), a try past the half-hour hold (one whose broadcast got no answer, which the ledger keeps for a day, too), a try on another chain, or a hardware account\'s try (its coins are its own); each time the swap goes out once, as a first try, and is recorded',
    Object.values(notCounted).every((r) => r.e === null && r.outs === 1 && r.asks === 0 && r.row === 'sent' && r.rows === 1), Object.entries(notCounted).map(([k, r]) => `${k}: ${tell19(r)}`).join(' | '))
  // What storage holds, read by a third copy of the store once this window's writes have landed: never this
  // window's memory, which is what a stale write would put back.
  const storedLedger = async () => {
    await sec.securePersisted('pending')
    return asOther(async (o) => {
      await o.refreshSecure('pending')
      return copy(o.secureGet('pending') ?? []).filter((x) => x.kind !== 'lasttry')
    })
  }
  const tellLedger = (list) => list.map((x) => `${x.kind}:${x.chainId}:${String(x.txid ?? x.hash).slice(0, 8)}${x.swap ? '(swap)' : ''}`).join(' ')
  // A Retry of a sent row is held as every try is (merge review, 2026-12-11): the first try's entry holds
  // every other form back until the network shows the bytes, so a seed payment on the same coin recorded since
  // got past a check or came after the network showed them, and the Retry is refused in words that claim nothing
  // (before, it went out). A Ledger account's payment, another coin's or another network's doesn't count.
  await fresh()
  const p9s = await prepare('btc>ltc')
  await rejects(() => xs.sendXSwap(p9s, client(async () => { throw new Error(NO_ANSWER) }), BTC))
  await pause(80)
  clock += 2 * MINUTE
  await otherWindowPays({})
  let seedOuts = 0
  const retrySeed = await rejects(() => xs.sendXSwap(p9s, client(async () => { seedOuts++; return p9s.built.txid }), BTC))
  await pause(80)
  const seedRow = xlog.findXSwap('btc', p9s.built.txid)?.state
  const afterSeed = await storedLedger()
  // Its own write to the ledger is made from storage read again (review 3): written from this window's copy,
  // it erased the tries other windows had recorded since, and their in-flight holds with them, on any coin.
  await fresh()
  const p9 = await prepare('btc>ltc')
  await rejects(() => xs.sendXSwap(p9, client(async () => { throw new Error(NO_ANSWER) }), BTC))
  await pause(80)
  clock += 2 * MINUTE
  await otherWindowPays({ account: 'ledger:btc:0123456789abcdef' })
  const OTHER_DOGE = txidOf('another window\'s dogecoin payment')
  const OTHER_EVM = `0x${'ab'.repeat(32)}`
  await asOther(async (o) => {
    await o.refreshSecure('pending')
    o.secureSet('pending', [...(o.secureGet('pending') ?? []),
      { kind: 'utxo', chainId: 'doge', txid: OTHER_DOGE, to: stranger(DOGE, 41), ts: clock, account: 'seed' },
      { kind: 'evm', chainId: 8453, hash: OTHER_EVM, nonce: 7, to: VEC.evm, ts: clock }])
    await o.securePersisted('pending')
  })
  let laterOuts = 0
  const retryBeside = await rejects(() => xs.sendXSwap(p9, client(async () => { laterOuts++; return p9.built.txid }), BTC))
  await pause(80)
  const retryRow = xlog.findXSwap('btc', p9.built.txid)?.state
  const afterRetry = await storedLedger()
  // A swap not found, reviewed again: that review is as fresh as a first try's (its form's in-flight check
  // dropped the swap's old entry, and nothing has scanned since), so another window's payment started during
  // it is held to the same rule: refused before the row is reopened, which stays "not found", and nothing is
  // written or sent (review 3; it went out over that payment, and erased its entry).
  await fresh()
  const p10 = await prepare('btc>ltc')
  await rejects(() => xs.sendXSwap(p10, client(async () => { throw new Error(NO_ANSWER) }), BTC))
  await pause(80)
  await xlog.updateXSwap('btc', p10.built.txid, { state: 'lost' }, sec.storeSession())
  clock += 45 * MINUTE
  // the swap form's in-flight check, as startPrepare runs it, before the fresh review's scan
  const formCheck = await utxoInFlightBlock('btc', async () => false, 'seed')
  await sec.securePersisted('pending')
  const atReview = pendingUtxo('btc').map((x) => x.txid)
  const p11 = await prepare('btc>ltc')
  clock += 20_000
  await otherWindowPays({})
  let reopenOuts = 0
  const reopenBeside = await rejects(() => xs.sendXSwap(p11, client(async () => { reopenOuts++; return p11.built.txid }), BTC))
  await pause(80)
  await xlog.syncXSwaps()
  const reopenRow = xlog.findXSwap('btc', p10.built.txid)?.state
  const afterReopen = await storedLedger()
  check('H19g a Retry of the same bytes is stopped by such a payment too (merge review), in the same words that claim nothing of the earlier try: nothing goes out, the record stays sent and the other window\'s entry stays on the ledger; beside a Ledger account\'s payment it goes out and keeps its record. The same swap reviewed again after it was called not found is (a fresh review, its old entry dropped by the form\'s check): with another window\'s payment recorded 20 s into that review, Confirm is refused, in words that speak of this try alone and never say the swap wasn\'t sent ("...so the wallet didn\'t send this swap again. Review the swap again to send it. If it did go out after all, the swap network\'s tracker shows where it stands."), nothing goes out, the row stays "not found" and the other window\'s entry stays on the ledger',
    refused(retrySeed, { cls: xs.XSwapRefused, re: PAID_MEANWHILE_LOST }) && seedOuts === 0 && seedRow === 'sent' && afterSeed.some((x) => x.txid === OTHER_PAYMENT) &&
      retryBeside === null && laterOuts === 1 && retryRow === 'sent' &&
      formCheck === null && atReview.length === 0 && p11.built.txid === p10.built.txid && refused(reopenBeside, { cls: xs.XSwapRefused, re: PAID_MEANWHILE_LOST }) &&
      !/wasn['\u2019]t sent|[Nn]othing was sent|nothing (?:has )?left/.test(said(reopenBeside)) && reopenOuts === 0 && reopenRow === 'lost' &&
      afterReopen.some((x) => x.txid === OTHER_PAYMENT) && !afterReopen.some((x) => x.swap === true),
    `Retry beside a seed payment: ${said(retrySeed).slice(0, 60)}, ${seedOuts} out, row ${seedRow} | beside a Ledger account's: ${said(retryBeside)}, ${laterOuts} out, row ${retryRow} | not found, reviewed again: form check ${formCheck === null ? 'clear' : formCheck.reason}, ledger at review [${atReview.join()}], same bytes ${p11.built.txid === p10.built.txid}, ${said(reopenBeside)}, ${reopenOuts} out, row ${reopenRow}, stored ledger [${tellLedger(afterReopen)}]`)
  check('H19h ...and the Retry\'s write to the in-flight ledger keeps what other windows wrote there meanwhile: their Ledger account\'s Bitcoin payment, a Dogecoin payment and a payment on Base are all still stored beside the swap\'s own entry, which is marked a swap\'s',
    retryBeside === null && [OTHER_PAYMENT, OTHER_DOGE].every((id) => afterRetry.some((x) => x.kind === 'utxo' && x.txid === id)) && afterRetry.some((x) => x.kind === 'evm' && x.hash === OTHER_EVM) &&
      afterRetry.some((x) => x.kind === 'utxo' && x.txid === p9.built.txid && x.swap === true) && afterRetry.length === 4,
    `stored after the Retry: [${tellLedger(afterRetry)}]`)
  // A swap the swap network has reported on, sent again: the coin's own data service showing the transaction
  // clears the try's flag on the ledger, and nothing goes out. That write too is made from storage read again
  // (after review 3): made from this window's copy, it erased what other windows had recorded since.
  await fresh()
  const p12 = await prepare('btc>ltc')
  await rejects(() => xs.sendXSwap(p12, client(async () => { throw new Error(NO_ANSWER) }), BTC))
  await pause(80)
  await xlog.updateXSwap('btc', p12.built.txid, { state: 'swapping' }, sec.storeSession())
  const flaggedBefore = pendingUtxo('btc').find((x) => x.txid === p12.built.txid)?.failed === true
  clock += MINUTE
  const OTHER_DOGE2 = txidOf('another window\'s second dogecoin payment')
  const OTHER_EVM2 = `0x${'cd'.repeat(32)}`
  await asOther(async (o) => {
    await o.refreshSecure('pending')
    o.secureSet('pending', [...(o.secureGet('pending') ?? []),
      { kind: 'utxo', chainId: 'doge', txid: OTHER_DOGE2, to: stranger(DOGE, 42), ts: clock, account: 'seed' },
      { kind: 'evm', chainId: 8453, hash: OTHER_EVM2, nonce: 8, to: VEC.evm, ts: clock }])
    await o.securePersisted('pending')
  })
  let shownOuts = 0
  let shownAsked = 0
  const shownSend = await rejects(() => xs.sendXSwap(p12, client(async () => { shownOuts++; return p12.built.txid }, async () => { shownAsked++; return true }), BTC))
  await pause(80)
  const afterShown = await storedLedger()
  const ownAfter = afterShown.find((x) => x.kind === 'utxo' && x.txid === p12.built.txid)
  check('H19i ...and so is the write that clears the flag when the swap network has reported the swap and the coin\'s own data service shows the transaction: nothing goes out, the swap\'s entry is kept unflagged and marked a swap\'s, and another window\'s Dogecoin payment and payment on Base, recorded meanwhile, are still stored',
    flaggedBefore && shownSend === null && shownOuts === 0 && shownAsked === 1 &&
      ownAfter !== undefined && ownAfter.failed !== true && ownAfter.swap === true &&
      afterShown.some((x) => x.kind === 'utxo' && x.txid === OTHER_DOGE2) && afterShown.some((x) => x.kind === 'evm' && x.hash === OTHER_EVM2),
    `flagged before ${flaggedBefore}; ${said(shownSend)}, ${shownOuts} out, data service asked ${shownAsked}; stored after: [${tellLedger(afterShown)}]`)
  // H19j: the gap the third review found (core-1). A payment another window records WITH its stamp (this build's pending.ts)
  // during the review, then a further Continue drops it because the network shows it; then Confirm.
  {
    const { mkdtempSync, copyFileSync, symlinkSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const { pathToFileURL } = await import('node:url')
    const dir = mkdtempSync(join(tmpdir(), 'kailah-xswap-b-'))
    for (const f of ['securestore.ts', 'pending.ts']) copyFileSync(`src/lib/${f}`, join(dir, f))
    symlinkSync(join(process.cwd(), 'node_modules'), join(dir, 'node_modules'), 'dir')
    const Bs = await import(pathToFileURL(join(dir, 'securestore.ts')).href)
    const Bp = await import(pathToFileURL(join(dir, 'pending.ts')).href)
    const OTHER = txidOf('core-1 payment')
    const run = async (lost) => {
      await fresh()
      let old = null
      if (lost) {
        old = await prepare('btc>ltc')
        await rejects(() => xs.sendXSwap(old, client(async () => { throw new Error(NO_ANSWER) }), BTC))
        await pause(80)
        await xlog.updateXSwap('btc', old.built.txid, { state: 'lost' }, sec.storeSession())
        clock += 45 * MINUTE
        await utxoInFlightBlock('btc', async () => false, 'seed') // the form's check drops the old entry
      }
      const p = await prepare('btc>ltc') // the gate is taken here, before the review
      clock += 20_000
      await Bs.unlockSecureStore(MN)
      await Bp.recordPending({ kind: 'utxo', chainId: 'btc', txid: OTHER, to: stranger(BTC, 40), ts: clock, account: 'seed' })
      await Bs.securePersisted('pending')
      Bs.lockSecureStore()
      clock += 5_000
      // a further Continue on a seed BTC form: the network shows B's payment, so its entry goes
      const cont = await utxoInFlightBlock('btc', async () => true, 'seed')
      const left = pendingUtxo('btc').filter((x) => x.txid === OTHER).length
      let outs = 0
      const e = await rejects(() => xs.sendXSwap(p, client(async () => { outs++; return p.built.txid }), BTC))
      await pause(80)
      await xlog.syncXSwaps()
      return { e, outs, cont, left, same: lost ? p.built.txid === old.built.txid : true, row: xlog.findXSwap('btc', p.built.txid)?.state ?? 'none' }
    }
    const first = await run(false)
    const again = await run(true)
    const tell = (r) => `${r.e === null ? 'SENT' : said(r.e).slice(0, 70)}, ${r.outs} out, continue ${r.cont === null ? 'clear' : r.cont.reason}, ${r.left} left, same bytes ${r.same}, row ${r.row}`
    check('H19j a payment another window recorded during the review and a further Continue then cleared refuses a first Confirm (PAID_MEANWHILE, nothing sent, no row) and a lost row\'s reopen (PAID_MEANWHILE_LOST, row stays lost)',
      first.cont === null && first.left === 0 && refused(first.e, { cls: xs.XSwapRefused, re: PAID_MEANWHILE }) && first.outs === 0 && first.row === 'none' &&
        again.cont === null && again.left === 0 && again.same && refused(again.e, { cls: xs.XSwapRefused, re: PAID_MEANWHILE_LOST }) && again.outs === 0 && again.row === 'lost',
      `first: ${tell(first)} | lost: ${tell(again)}`)
  }
  // H19k: a try another window records in the moment between Confirm's pre-check and the
  // broadcast's own record (while the swap's row is being stored): broadcastUtxo's gated recordPending refuses.
  {
    const { mkdtempSync, copyFileSync, symlinkSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const { pathToFileURL } = await import('node:url')
    const dir = mkdtempSync(join(tmpdir(), 'kailah-xswap-k-'))
    for (const f of ['securestore.ts', 'pending.ts']) copyFileSync(`src/lib/${f}`, join(dir, f))
    symlinkSync(join(process.cwd(), 'node_modules'), join(dir, 'node_modules'), 'dir')
    const Bs = await import(pathToFileURL(join(dir, 'securestore.ts')).href)
    const Bp = await import(pathToFileURL(join(dir, 'pending.ts')).href)
    await fresh()
    const p = await prepare('btc>ltc')
    await sec.securePersisted('pending')
    const blob0 = store.has(PENDING) ? store.get(PENDING) : null
    await Bs.unlockSecureStore(MN)
    await Bp.recordPending({ kind: 'utxo', chainId: 'btc', txid: txidOf('h19k payment'), to: stranger(BTC, 43), ts: clock, account: 'seed' })
    await Bs.securePersisted('pending')
    Bs.lockSecureStore()
    const blob1 = store.get(PENDING)
    if (blob0 === null) store.delete(PENDING)
    else store.set(PENDING, blob0)
    const realSet = globalThis.localStorage.setItem
    let swapped = false
    globalThis.localStorage.setItem = (k, v) => {
      realSet.call(globalThis.localStorage, k, v)
      if (k === KEY && !swapped) { swapped = true; store.set(PENDING, blob1) }
    }
    let outs = 0
    const e = await rejects(() => xs.sendXSwap(p, client(async () => { outs++; return p.built.txid }), BTC))
    globalThis.localStorage.setItem = realSet
    await pause(80)
    await xlog.syncXSwaps()
    const row = xlog.findXSwap('btc', p.built.txid)?.state ?? 'none'
    const mine = pendingUtxo('btc').filter((x) => x.txid === p.built.txid).length
    check('H19k a try recorded while the first try\'s row is being stored refuses it at the broadcast\'s own record: PAID_MEANWHILE, nothing sent, the row taken back, no ledger entry for the swap',
      swapped && refused(e, { cls: xs.XSwapRefused, re: PAID_MEANWHILE }) && outs === 0 && row === 'none' && mine === 0,
      `${swapped ? '' : 'not swapped, '}${e === null ? 'SENT' : said(e).slice(0, 70)}, ${outs} out, row ${row}, ${mine} swap entries`)
  }
  // H19l to H19q (merge review, 2026-12-11, and the review of its fix): every later try is held as a first try is
  // (otherTryLately, its flagged entry and broadcast under the gate the prepared swap carries, which the swap's own
  // records move). Another window's payment is recorded by a second copy of the ledger code, stamp and all.
  {
    const { mkdtempSync, copyFileSync, symlinkSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const { pathToFileURL } = await import('node:url')
    const dir = mkdtempSync(join(tmpdir(), 'kailah-xswap-l-'))
    for (const f of ['securestore.ts', 'pending.ts']) copyFileSync(`src/lib/${f}`, join(dir, f))
    symlinkSync(join(process.cwd(), 'node_modules'), join(dir, 'node_modules'), 'dir')
    const Bs = await import(pathToFileURL(join(dir, 'securestore.ts')).href)
    const Bp = await import(pathToFileURL(join(dir, 'pending.ts')).href)
    const EARLIER_UNKNOWN = /^The wallet couldn['\u2019]t ask the network whether an earlier try of this swap went out, so it didn['\u2019]t send it again\. Try again in a few minutes\. If it did go out, the swap network['\u2019]s tracker shows where it stands\.$/
    const LOCKED_WORDS = /^The wallet has been locked since this swap was prepared, so it stopped before sending it\. Start the swap again\.$/
    const otherPays = async (n) => {
      await Bs.unlockSecureStore(MN)
      await Bp.recordPending({ kind: 'utxo', chainId: 'btc', txid: txidOf(`held payment ${n}`), to: stranger(BTC, 50 + n), ts: clock, account: 'seed' })
      await Bs.securePersisted('pending')
      Bs.lockSecureStore()
    }
    const rowNow = async (txid) => { await xlog.syncXSwaps(); return xlog.findXSwap('btc', txid)?.state ?? 'none' }
    const ownEntries = async (txid) => { await sec.refreshSecure('pending'); return pendingUtxo('btc').filter((x) => x.txid === txid) }
    // a swap whose first try got no answer: its row is sent and its entry flagged
    const unanswered = async () => {
      await fresh()
      const old = await prepare('btc>ltc')
      await rejects(() => xs.sendXSwap(old, client(async () => { throw new Error(NO_ANSWER) }), BTC))
      await pause(80)
      return old
    }
    const tellRun = (r) => `${r.e === null ? 'SENT' : said(r.e).slice(0, 60)}, ${r.outs} out, asked ${r.asked ?? 0}, form check ${r.formCheck === null ? 'clear' : r.formCheck.reason}, same bytes ${r.same}, row ${r.row}, own entries [${r.mine.map((x) => `${x.ts === r.at ? 'now' : x.ts === r.oldTs ? 'old' : x.ts}${x.failed ? ' flagged' : ''}${x.swap ? ' swap' : ''}`).join()}]`
    // H19l: still marked sent, 35 minutes on: a form's check asks about the flagged entry, the network doesn't show
    // it, and the check drops it. A fresh review then builds the same bytes again.
    const heldSent = async (pays) => {
      const old = await unanswered()
      clock += 35 * MINUTE
      const formCheck = await utxoInFlightBlock('btc', async () => false, 'seed')
      const p = await prepare('btc>ltc')
      clock += 5_000
      if (pays) await otherPays(1)
      let outs = 0
      const e = await rejects(() => xs.sendXSwap(p, client(async () => { outs++; return p.built.txid }), BTC))
      await pause(80)
      return { e, outs, at: clock, formCheck, same: p.built.txid === old.built.txid, row: await rowNow(p.built.txid), mine: await ownEntries(p.built.txid) }
    }
    const sentPaid = await heldSent(true)
    const sentClear = await heldSent(false)
    check('H19l a fresh review that builds again the bytes of a swap still marked sent, once a form\'s check has dropped its flagged entry, is held as a first try is: a payment another window recorded during the review refuses it (PAID_MEANWHILE_LOST, nothing sent or recorded, the row still sent), and without one it goes out with an entry of its own',
      sentPaid.formCheck === null && sentPaid.same && refused(sentPaid.e, { cls: xs.XSwapRefused, re: PAID_MEANWHILE_LOST }) && sentPaid.outs === 0 && sentPaid.row === 'sent' && sentPaid.mine.length === 0 &&
        sentClear.formCheck === null && sentClear.same && sentClear.e === null && sentClear.outs === 1 && sentClear.row === 'sent' && sentClear.mine.length === 1 && sentClear.mine[0].swap === true,
      `paid meanwhile: ${tellRun(sentPaid)} | clear: ${tellRun(sentClear)}`)
    // H19m: not found, 45 minutes on: the form's check can't ask about the flagged entry, so it keeps it and goes
    // on. On the ledger that entry would let the gate pass this try (recordPending's same-bytes rule), so Confirm asks
    // the coin's data service itself. `answer`: what it says; 'paid' is "not shown", with another window paying in
    // that very moment, after the check for other tries.
    const heldLost = async (answer) => {
      const old = await unanswered()
      const oldTs = (await ownEntries(old.built.txid))[0]?.ts
      await xlog.updateXSwap('btc', old.built.txid, { state: 'lost' }, sec.storeSession())
      clock += 45 * MINUTE
      const formCheck = await utxoInFlightBlock('btc', async () => { throw new Error('busy') }, 'seed')
      const kept = (await ownEntries(old.built.txid)).length
      const p = await prepare('btc>ltc')
      clock += 5_000
      let outs = 0
      let asked = 0
      const seen = async () => {
        asked++
        if (answer === 'paid') { await otherPays(2); return false }
        if (answer === 'busy') throw new Error('busy')
        return answer === 'shown'
      }
      const e = await rejects(() => xs.sendXSwap(p, client(async () => { outs++; return p.built.txid }, seen), BTC))
      await pause(80)
      return { e, outs, asked, at: clock, formCheck, kept, oldTs, same: p.built.txid === old.built.txid, row: await rowNow(p.built.txid), mine: await ownEntries(p.built.txid) }
    }
    const lostPaid = await heldLost('paid')
    const lostUnseen = await heldLost('unseen')
    const lostShown = await heldLost('shown')
    const lostBusy = await heldLost('busy')
    const setUp = (r) => r.formCheck === null && r.kept === 1 && r.same && r.asked === 1
    check('H19m a swap not found, reviewed again while its old flagged entry is still on the ledger (the form\'s check couldn\'t ask about it): Confirm asks the coin\'s data service once. Not shown, the entry is dropped first, so the gate is not passed by it: a payment another window records in that moment refuses the try (PAID_MEANWHILE_LOST, nothing sent or recorded, the row left lost); without one it goes out, the row sent and its entry dated now',
      setUp(lostPaid) && refused(lostPaid.e, { cls: xs.XSwapRefused, re: PAID_MEANWHILE_LOST }) && lostPaid.outs === 0 && lostPaid.row === 'lost' && lostPaid.mine.length === 0 &&
        setUp(lostUnseen) && lostUnseen.e === null && lostUnseen.outs === 1 && lostUnseen.row === 'sent' && lostUnseen.mine.length === 1 && lostUnseen.mine[0].ts === lostUnseen.at && lostUnseen.mine[0].swap === true,
      `paid meanwhile: ${tellRun(lostPaid)} | not shown: ${tellRun(lostUnseen)}`)
    check('H19m2 ...shown, the entry stays and the same bytes go out again, the row sent; no answer refuses as "try later" (XSwapUnavailable, in words that claim nothing of the earlier try), nothing sent, the row left lost and the old entry kept as it was',
      setUp(lostShown) && lostShown.e === null && lostShown.outs === 1 && lostShown.row === 'sent' && lostShown.mine.length === 1 &&
        setUp(lostBusy) && refused(lostBusy.e, { cls: xs.XSwapUnavailable, re: EARLIER_UNKNOWN }) && lostBusy.outs === 0 && lostBusy.row === 'lost' &&
        lostBusy.mine.length === 1 && lostBusy.mine[0].ts === lostBusy.oldTs && lostBusy.mine[0].failed === true,
      `shown: ${tellRun(lostShown)} | no answer: ${tellRun(lostBusy)}`)
    // H19m3: the same old flagged entry, the swap network having reported the swap (one server's word): the
    // answer the data service gave to clear the flag is the one used, never asked twice.
    const heldReported = async (answer) => {
      const old = await unanswered()
      await xlog.updateXSwap('btc', old.built.txid, { state: 'swapping' }, sec.storeSession())
      clock += 45 * MINUTE
      const formCheck = await utxoInFlightBlock('btc', async () => { throw new Error('busy') }, 'seed')
      const kept = (await ownEntries(old.built.txid)).length
      const p = await prepare('btc>ltc')
      clock += 5_000
      let outs = 0
      let asked = 0
      const seen = async () => { asked++; if (answer === 'busy') throw new Error('busy'); return false }
      const e = await rejects(() => xs.sendXSwap(p, client(async () => { outs++; return p.built.txid }, seen), BTC))
      await pause(80)
      return { e, outs, asked, at: clock, formCheck, kept, same: p.built.txid === old.built.txid, row: await rowNow(p.built.txid), mine: await ownEntries(p.built.txid) }
    }
    const reportedBusy = await heldReported('busy')
    const reportedUnseen = await heldReported('unseen')
    check('H19m3 ...and so when the swap network has reported the swap: the data service is asked once, its "can\'t tell" refuses as "try later" (nothing sent, the old entry kept), its "not shown" drops the old entry and the bytes go out again, the row as the network reported it',
      setUp(reportedBusy) && refused(reportedBusy.e, { cls: xs.XSwapUnavailable, re: EARLIER_UNKNOWN }) && reportedBusy.outs === 0 && reportedBusy.row === 'swapping' && reportedBusy.mine.length === 1 && reportedBusy.mine[0].failed === true &&
        setUp(reportedUnseen) && reportedUnseen.e === null && reportedUnseen.outs === 1 && reportedUnseen.row === 'swapping' && reportedUnseen.mine.length === 1 && reportedUnseen.mine[0].ts === reportedUnseen.at,
      `can't tell: ${tellRun(reportedBusy)} | not shown: ${tellRun(reportedUnseen)}`)
    // H19p: the review of the fix (2026-12-11). Whether a later try is held must not depend on the device's clock: a
    // clock set back 10 minutes before the fresh review makes the swap's old entry look under half an hour old, and
    // another window's payment recorded during the review must still refuse it (it went out under a clock rule).
    {
      const old = await unanswered()
      clock += 35 * MINUTE
      const formCheck = await utxoInFlightBlock('btc', async () => { throw new Error('busy') }, 'seed')
      const kept = (await ownEntries(old.built.txid)).length
      clock -= 10 * MINUTE
      const p = await prepare('btc>ltc')
      clock += 5_000
      await otherPays(4)
      let outs = 0
      let asked = 0
      const e = await rejects(() => xs.sendXSwap(p, client(async () => { outs++; return p.built.txid }, async () => { asked++; return false }), BTC))
      await pause(80)
      check('H19p a fresh review that builds again the bytes of a swap still marked sent is held whatever the device\'s clock says: set back 10 minutes, so that the swap\'s old flagged entry looks under half an hour old, another window\'s payment recorded during the review still refuses it (PAID_MEANWHILE_LOST), nothing sent and nobody asked',
        formCheck === null && kept === 1 && p.built.txid === old.built.txid && refused(e, { cls: xs.XSwapRefused, re: PAID_MEANWHILE_LOST }) && outs === 0 && asked === 0 && (await rowNow(p.built.txid)) === 'sent',
        `form check ${formCheck === null ? 'clear' : formCheck.reason}, kept ${kept}, ${e === null ? 'SENT' : said(e).slice(0, 60)}, ${outs} out, asked ${asked}`)
    }
    // H19q: a Retry is not refused by the swap's own records. Two tries with no answer, then a form (any window)
    // finds the swap landed and the user goes on ("Send again anyway" drops the entry); a third try of the same
    // prepared swap goes out: every record of the swap moved its gate, and nothing else was recorded.
    {
      await fresh()
      const p = await prepare('btc>ltc')
      await rejects(() => xs.sendXSwap(p, client(async () => { throw new Error(NO_ANSWER) }), BTC))
      await pause(80)
      clock += MINUTE
      const second = await rejects(() => xs.sendXSwap(p, client(async () => { throw new Error(NO_ANSWER) }), BTC))
      await pause(80)
      clock += MINUTE
      const landed = await utxoInFlightBlock('btc', async () => true, 'seed')
      if (landed !== null) await pendingLib.dismissLanded(landed.entry)
      const left = (await ownEntries(p.built.txid)).length
      clock += MINUTE
      let outs = 0
      const e = await rejects(() => xs.sendXSwap(p, client(async () => { outs++; return p.built.txid }), BTC))
      await pause(80)
      check('H19q a Retry of a swap is not refused by the swap\'s own earlier records: after two tries with no answer and a form that found it landed and was told to go on, a third try of the same prepared swap goes out, the row sent',
        second !== null && landed?.reason === 'landed' && left === 0 && e === null && outs === 1 && (await rowNow(p.built.txid)) === 'sent',
        `second try: ${said(second).slice(0, 40)}, check ${landed === null ? 'clear' : landed.reason}, ${left} left, third: ${e === null ? 'SENT' : said(e).slice(0, 60)}, ${outs} out`)
    }
    // H19r: a Ledger account's payment, recorded by this build (stamp and all), never holds the seed account's swap
    // back: its stamp is its own account's (final review of the fix, 2026-12-11; H19f and H19g write a bare entry).
    {
      const ledgerPays = async (n) => {
        await Bs.unlockSecureStore(MN)
        await Bp.recordPending({ kind: 'utxo', chainId: 'btc', txid: txidOf(`ledger payment ${n}`), to: stranger(BTC, 70 + n), ts: clock, account: 'ledger:btc:0123456789abcdef' })
        await Bs.securePersisted('pending')
        Bs.lockSecureStore()
      }
      await fresh()
      const p = await prepare('btc>ltc')
      clock += 5_000
      await ledgerPays(1)
      let outs1 = 0
      const first = await rejects(() => xs.sendXSwap(p, client(async () => { throw new Error(NO_ANSWER) }, async () => { outs1++; return false }), BTC))
      await pause(80)
      const afterFirst = (await ownEntries(p.built.txid)).length
      clock += MINUTE
      await ledgerPays(2)
      let outs2 = 0
      const retry = await rejects(() => xs.sendXSwap(p, client(async () => { outs2++; return p.built.txid }), BTC))
      await pause(80)
      check('H19r a Ledger account\'s payments on the same coin, recorded with their own stamps before a first try and before its Retry, hold neither back: the first try is recorded and sent (no answer), and the Retry goes out',
        first instanceof Error && !(first instanceof xs.XSwapRefused) && afterFirst === 1 && retry === null && outs2 === 1 && (await rowNow(p.built.txid)) === 'sent',
        `first: ${said(first).slice(0, 50)}, ${afterFirst} own entries | Retry: ${retry === null ? 'SENT' : said(retry).slice(0, 60)}, ${outs2} out`)
    }
    // H19s to H19u (merge of main's 48a2d8f, 2026-12-11): the in-flight ledger's record must be on the disk before
    // the bytes go out, and pending.ts refuses with RecordNotStored when the browser won't store it. The swap puts
    // that in its own words: a first try takes its row back and may say nothing was sent; a later try speaks of
    // itself and leaves the row as it was; a Retry of bytes already on record is covered by that record.
    {
      const LEDGER_NOT_STORED = /^This browser wouldn['\u2019]t let the wallet save its record of this payment, which keeps a swap whose answer gets lost from being paid twice, so it stopped before sending it\. Nothing was sent; review the swap again in a moment\.$/
      const LEDGER_NOT_STORED_AGAIN = /^This browser wouldn['\u2019]t let the wallet save its record of this try, so the wallet didn['\u2019]t send this swap again\. Review the swap again in a moment\. If an earlier try did go out, the swap network['\u2019]s tracker shows where it stands\.$/
      const refusing = async (fn) => {
        const realSet = globalThis.localStorage.setItem
        globalThis.localStorage.setItem = (k, v) => { if (k === PENDING) throw new Error('QuotaExceededError'); realSet.call(globalThis.localStorage, k, v) }
        try { return await fn() } finally { globalThis.localStorage.setItem = realSet }
      }
      // H19s: a first try
      await fresh()
      const p = await prepare('btc>ltc')
      clock += 5_000
      let outs = 0
      const e = await refusing(() => rejects(() => xs.sendXSwap(p, client(async () => { outs++; return p.built.txid }), BTC)))
      await pause(80)
      const row = await rowNow(p.built.txid)
      const mine = await ownEntries(p.built.txid)
      const p2 = await prepare('btc>ltc')
      clock += 5_000
      let outs2 = 0
      const e2 = await rejects(() => xs.sendXSwap(p2, client(async () => { outs2++; return p2.built.txid }), BTC))
      await pause(80)
      check('H19s a first try whose in-flight record the browser won\'t store is refused in the swap\'s own words ("try later"), nothing sent, its row taken back and no entry left; once storage takes writes again a fresh review goes out',
        refused(e, { cls: xs.XSwapUnavailable, re: LEDGER_NOT_STORED }) && outs === 0 && row === 'none' && mine.length === 0 && e2 === null && outs2 === 1 && (await rowNow(p2.built.txid)) === 'sent',
        `${said(e).slice(0, 70)}, ${outs} out, row ${row}, ${mine.length} entries | again: ${e2 === null ? 'SENT' : said(e2).slice(0, 60)}, ${outs2} out`)
      // H19t: later tries with no entry of their own on the ledger (a form's check dropped it): a swap not found,
      // and one still marked sent
      const laterRefused = async (state) => {
        const old = await unanswered()
        if (state === 'lost') await xlog.updateXSwap('btc', old.built.txid, { state: 'lost' }, sec.storeSession())
        clock += 35 * MINUTE
        const formCheck = await utxoInFlightBlock('btc', async () => false, 'seed')
        const q = await prepare('btc>ltc')
        clock += 5_000
        let n = 0
        const err = await refusing(() => rejects(() => xs.sendXSwap(q, client(async () => { n++; return q.built.txid }), BTC)))
        await pause(80)
        return { err, n, formCheck, same: q.built.txid === old.built.txid, row: await rowNow(q.built.txid), mine: await ownEntries(q.built.txid) }
      }
      const lostRun = await laterRefused('lost')
      const sentRun = await laterRefused('sent')
      const tellT = (r) => `${said(r.err).slice(0, 70)}, ${r.n} out, form check ${r.formCheck === null ? 'clear' : r.formCheck.reason}, same ${r.same}, row ${r.row}, ${r.mine.length} entries`
      check('H19t a later try whose in-flight record the browser won\'t store is refused in words that speak of this try and claim nothing of the earlier one, nothing sent and no entry left, and the row stays as it was (a swap not found stays not found)',
        [lostRun, sentRun].every((r) => r.formCheck === null && r.same && refused(r.err, { cls: xs.XSwapUnavailable, re: LEDGER_NOT_STORED_AGAIN }) && r.n === 0 && r.mine.length === 0) &&
          lostRun.row === 'lost' && sentRun.row === 'sent',
        `lost: ${tellT(lostRun)} | sent: ${tellT(sentRun)}`)
      // H19u: a Retry of bytes the ledger already holds is covered by that record
      const q = await unanswered()
      clock += MINUTE
      let n = 0
      const err = await refusing(() => rejects(() => xs.sendXSwap(q, client(async () => { n++; return q.built.txid }), BTC)))
      await pause(80)
      check('H19u a Retry of the same prepared swap goes out with the browser refusing writes: the first try\'s record covers these bytes, and stays',
        err === null && n === 1 && (await rowNow(q.built.txid)) === 'sent' && (await ownEntries(q.built.txid)).length === 1,
        `${err === null ? 'SENT' : said(err).slice(0, 70)}, ${n} out`)
      // H19v (merge of main's 96a2fc5, 2026-12-15): a try whose in-flight record the browser wouldn't store leaves
      // its stamp in this window alone (a form's check that drops nothing writes nothing, so it stays there).
      // Another window's payment during the next review is dated from storage: at or before that stamp once the
      // clock is set back, or when storage's stamps already lie ahead of the clock (then the two tie). A further
      // Continue then clears that payment's entry (the network shows it), so only the stamp can show it to the
      // Confirm: the ledger's merge dates the other window's stamp past this window's. `back`: how far the clock is
      // set back after the refused try; `ahead`: a try another window made, before, while the clock ran that far
      // ahead; `pays`: whether the other window pays during the review; `later`: the refused try and the review are
      // later tries of a swap still marked sent (its first try got no answer, and a form's check dropped its
      // flagged entry 35 minutes on), not first tries.
      const seedStampOnDisk = async () => {
        await Bs.unlockSecureStore(MN)
        await Bs.refreshSecure('pending')
        const items = Bs.secureGet('pending')
        Bs.lockSecureStore()
        const ts = (Array.isArray(items) ? items : []).filter((x) => x?.kind === 'lasttry' && x.of === 'utxo' && x.chainId === 'btc' && (x.account === undefined || x.account === 'seed')).map((x) => x.ts)
        return ts.length === 0 ? null : Math.max(...ts)
      }
      const hiddenRun = async ({ back = 0, ahead = 0, pays = true, later = false }) => {
        let old = null
        if (later) {
          old = await unanswered()
          clock += 35 * MINUTE
          await utxoInFlightBlock('btc', async () => false, 'seed') // a form's check drops the old flagged entry
        } else await fresh()
        if (ahead !== 0) {
          clock += ahead
          await Bs.unlockSecureStore(MN)
          const early = { kind: 'utxo', chainId: 'btc', txid: txidOf('early payment'), to: stranger(BTC, 80), ts: clock, account: 'seed' }
          await Bp.recordPending(early)
          await Bp.dropPending(early)
          await Bs.securePersisted('pending')
          Bs.lockSecureStore()
          clock -= ahead
        }
        const p0 = await prepare('btc>ltc')
        clock += 5_000
        let outs0 = 0
        // storage refuses every ledger write until the try's own writes have settled, as check-pending's S
        // section models a refusing store: a later try's refusal returns while its take-back write is still being
        // encrypted, and that write, landing once storage takes writes again, would save the window. (A full quota
        // alone may let it through: in Chromium only a write that grows the stored copy is refused.)
        const e0 = await refusing(async () => {
          const err = await rejects(() => xs.sendXSwap(p0, client(async () => { outs0++; return p0.built.txid }), BTC))
          await sec.securePersisted('pending')
          return err
        })
        const unsaved = (await sec.securePersisted('pending')) === false
        await pause(80)
        clock -= back
        const p = await prepare('btc>ltc')
        const formCheck = await utxoInFlightBlock('btc', async () => false, 'seed')
        const still = (await sec.securePersisted('pending')) === false
        clock += 20_000
        let theirs = null
        if (pays) {
          await otherPays(9)
          theirs = await seedStampOnDisk()
        }
        clock += 5_000
        const cont = await utxoInFlightBlock('btc', async () => true, 'seed') // a further Continue: the network shows it
        const left = pendingUtxo('btc').filter((x) => x.txid === txidOf('held payment 9')).length
        let outs = 0
        const e = await rejects(() => xs.sendXSwap(p, client(async () => { outs++; return p.built.txid }), BTC))
        await pause(80)
        return {
          later,
          first: refused(e0, { cls: xs.XSwapUnavailable, re: later ? LEDGER_NOT_STORED_AGAIN : LEDGER_NOT_STORED }) && outs0 === 0,
          unsaved: unsaved && still,
          // the premise: storage dated the other window's payment at or before the stamp the review's gate holds
          hidden: theirs !== null && typeof p.gate?.last === 'number' && theirs <= p.gate.last,
          same: later ? p0.built.txid === old.built.txid && p.built.txid === old.built.txid : true,
          formCheck, cont, left, e, outs, row: await rowNow(p.built.txid),
        }
      }
      const tellV = (r) => `${r.first ? 'refused first' : 'NOT REFUSED FIRST'}, ${r.unsaved ? 'unsaved' : 'SAVED'}, ${r.hidden ? 'dated at or before' : 'not hidden'}, same bytes ${r.same}, form check ${r.formCheck === null ? 'clear' : r.formCheck.reason}, continue ${r.cont === null ? 'clear' : r.cont.reason}, ${r.left} left: ${r.e === null ? 'SENT' : said(r.e).slice(0, 60)}, ${r.outs} out, row ${r.row}`
      const runs = {
        'first, clock set back': await hiddenRun({ back: 2 * MINUTE }),
        'first, stamps ahead': await hiddenRun({ ahead: 60 * MINUTE }),
        'later, clock set back': await hiddenRun({ back: 2 * MINUTE, later: true }),
        'later, stamps ahead': await hiddenRun({ ahead: 60 * MINUTE, later: true }),
      }
      const controls = {
        'first, clock set back, no payment': await hiddenRun({ back: 2 * MINUTE, pays: false }),
        'first, stamps ahead, no payment': await hiddenRun({ ahead: 60 * MINUTE, pays: false }),
        'later, clock set back, no payment': await hiddenRun({ back: 2 * MINUTE, pays: false, later: true }),
      }
      const set = (r) => r.first && r.unsaved && r.same && r.formCheck === null && r.cont === null && r.left === 0
      const held = (r) => set(r) && r.hidden && r.outs === 0 &&
        (r.later ? refused(r.e, { cls: xs.XSwapRefused, re: PAID_MEANWHILE_LOST }) && r.row === 'sent' : refused(r.e, { cls: xs.XSwapRefused, re: PAID_MEANWHILE }) && r.row === 'none')
      const tellAll = (o) => Object.entries(o).map(([k, r]) => `${k}: ${tellV(r)}`).join(' | ')
      check('H19v a try the browser wouldn\'t record leaves its stamp in this window alone; another window\'s payment during the next review, dated at or before it (the clock set back two minutes, or stamps already ahead of the clock, a tie), whose entry a further Continue then cleared, still refuses that review\'s Confirm, a first try (PAID_MEANWHILE, no row) and a later try of a swap still marked sent (PAID_MEANWHILE_LOST, the row still sent), with nothing sent; with no such payment each goes out',
        Object.values(runs).every(held) && Object.values(controls).every((r) => set(r) && r.e === null && r.outs === 1 && r.row === 'sent'),
        `${tellAll(runs)} || ${tellAll(controls)}`)
    }
    // H19n: the wallet locks in the moment after a first try's row is stored and before the broadcast's own record.
    await fresh()
    const p = await prepare('btc>ltc')
    await sec.securePersisted('pending')
    const realSet = globalThis.localStorage.setItem
    const realGet = globalThis.localStorage.getItem
    let armed = false
    let locked = false
    globalThis.localStorage.setItem = (k, v) => {
      realSet.call(globalThis.localStorage, k, v)
      if (k === KEY) armed = true
    }
    globalThis.localStorage.getItem = (k) => {
      if (k === PENDING && armed && !locked) { locked = true; sec.lockSecureStore() }
      return realGet.call(globalThis.localStorage, k)
    }
    let outs = 0
    const e = await rejects(() => xs.sendXSwap(p, client(async () => { outs++; return p.built.txid }), BTC))
    globalThis.localStorage.setItem = realSet
    globalThis.localStorage.getItem = realGet
    await pause(80)
    await sec.unlockSecureStore(MN)
    const lockedRow = await rowNow(p.built.txid)
    const lockedMine = await ownEntries(p.built.txid)
    const formCheck = await utxoInFlightBlock('btc', async () => false, 'seed')
    const p2 = await prepare('btc>ltc')
    clock += 5_000
    await otherPays(3)
    let outs2 = 0
    const e2 = await rejects(() => xs.sendXSwap(p2, client(async () => { outs2++; return p2.built.txid }), BTC))
    await pause(80)
    check('H19n the wallet locked between a first try\'s stored row and its ledger record: the swap\'s own LOCKED words, nothing sent or recorded in the ledger; the row, which nothing may take back after a lock, stays sent, and a fresh review that builds the same bytes is held as a first try is (another window\'s payment during it refuses it, PAID_MEANWHILE_LOST, nothing sent)',
      locked && refused(e, { cls: xs.XSwapRefused, re: LOCKED_WORDS }) && outs === 0 && lockedRow === 'sent' && lockedMine.length === 0 &&
        formCheck === null && p2.built.txid === p.built.txid && refused(e2, { cls: xs.XSwapRefused, re: PAID_MEANWHILE_LOST }) && outs2 === 0 && (await rowNow(p.built.txid)) === 'sent',
      `${locked ? '' : 'never locked, '}${said(e).slice(0, 60)}, ${outs} out, row ${lockedRow}, ${lockedMine.length} entries | again: ${said(e2).slice(0, 60)}, ${outs2} out`)
    // H19o: prepare takes only the seed account's gate for the coin it swaps from
    await fresh()
    const NETWORK = /not the one that was reviewed \(network\)/
    const wrongGates = {
      'no gate': undefined,
      'another coin\'s': await ledgerGate('utxo', 'ltc', 'seed'),
      'a gate for every account': await ledgerGate('utxo', 'btc'),
      'another account\'s': await ledgerGate('utxo', 'btc', 'ledger'),
      'another kind of entry\'s': await ledgerGate('evm', 'btc', 'seed'),
    }
    const taken = []
    for (const [what, gate] of Object.entries(wrongGates)) {
      const r = await prepare('btc>ltc', { gate }).then(() => null, (x) => x)
      if (!refused(r, { cls: xs.XSwapRefused, re: NETWORK })) taken.push(`${what}: ${said(r)}`)
    }
    check('H19o prepare refuses a gate that is not the seed account\'s on the coin it swaps from (none, another coin\'s, one for every account, another account\'s, another kind\'s), as a swap not as reviewed, before anything is asked',
      taken.length === 0 && xlog.xswaps().length === 0, taken.join(' | ') || 'all refused')
  }
  plainWords('H20')
})

await group('H3 later tries', async () => {
  // the tries after the first, and what stops a send without claiming anything
  const RETRY_WORDS = "This review is over ten minutes old, so the wallet won't send it again. If the first try reached the network, the swap carries on and Activity will show it. If it didn't, nothing has left your wallet, and you can start a new swap once the wallet can tell, which takes up to half an hour."
  const CLAIMS = /nothing was sent|not sent|never sent|nothing left/i
  const entryOf = (c, txid) => pendingUtxo(c).find((e) => e.txid === txid)
  const unanswered = async (pair, chain) => {
    const p = await prepare(pair)
    const first = await rejects(() => xs.sendXSwap(p, client(async () => { throw new Error(NO_ANSWER) }), chain))
    await pause(80)
    return { p, first }
  }
  // the bytes about to go out are read again against the plan, at every try
  await fresh()
  const plan = await prepare('btc>ltc')
  const built = (change) => ({ ...plan, built: { ...plan.built, ...change } })
  const notAsReviewed = {
    'another limit in the plan': [{ ...plan, limit: plan.limit + 1n }, BTC],
    'another destination in the plan': [{ ...plan, toAddress: deriveAt(LTC, 0, 9).address }, BTC],
    'other words for the instruction': [built({ memo: `${plan.built.memo} ` }), BTC],
    'another amount': [built({ amount: plan.built.amount + 1n }), BTC],
    'another address paid': [built({ toAddress: deriveAt(BTC, 0, 9).address }), BTC],
    'another id': [built({ txid: txidOf('not these bytes') }), BTC],
    'bytes cut short': [built({ hex: plan.built.hex.slice(0, -8) }), BTC],
    'another coin\'s network': [plan, LTC],
    // read with the right network, the bytes would pass: only the wallet's own settings for the coin may send them
    'a copy of Bitcoin\'s settings, not the wallet\'s own': [plan, { ...BTC }],
    'Bitcoin\'s settings under Litecoin\'s name': [plan, { ...BTC, id: 'ltc' }],
  }
  const slipped = []
  let planOuts = 0
  for (const [what, [p, chain]] of Object.entries(notAsReviewed)) {
    const e = await rejects(() => xs.sendXSwap(p, client(async () => { planOuts++; return p.built.txid }), chain))
    await pause(40)
    if (!(refused(e, { cls: xs.XSwapRefused, re: /not the one that was reviewed/ }) && xlog.xswaps().length === 0 && pendingUtxo('btc').length === 0 && pendingUtxo('ltc').length === 0)) slipped.push(`${what}: ${said(e)}`)
  }
  await rejects(() => xs.sendXSwap(plan, client(async () => { throw new Error(NO_ANSWER) }), BTC))
  await pause(80)
  const laterToo = await rejects(() => xs.sendXSwap({ ...plan, limit: plan.limit + 1n }, client(async () => { planOuts++; return plan.built.txid }), BTC))
  check('H49 the bytes are read once more against the plan before they go out, on a first try and on a later one: a plan that names another limit, destination, amount, address paid or id than the bytes carry, other words for the instruction, bytes that don\'t read, another coin\'s network, or settings for the coin that are not the wallet\'s own (a copy of them, or Bitcoin\'s under Litecoin\'s name, which would read the bytes as they are) is refused before anything is recorded or sent',
    slipped.length === 0 && planOuts === 0 && laterToo instanceof xs.XSwapRefused && /not the one that was reviewed/.test(laterToo.message) && entryOf('btc', plan.built.txid)?.failed === true, slipped.join(' | ') || said(laterToo).slice(0, 60))

  // a list with no row in it, as this wallet's key writes one: what another window's older copy holds
  await freshStore()
  sec.secureSet('xswaps', { v: 1, list: [] })
  await sec.securePersisted('xswaps')
  const EMPTY_LIST = store.get(KEY)

  // the ten minutes
  await fresh()
  const { p: g } = await unanswered('ltc>btc', LTC)
  clock = g.at + 10 * MINUTE
  let outs = 0
  let onItsWay = null
  const inTime = await rejects(() => xs.sendXSwap(g, client(async () => { outs++; onItsWay = { ...entryOf('ltc', g.built.txid) }; return g.built.txid }), LTC))
  await pause(80)
  const dated = entryOf('ltc', g.built.txid)?.ts
  clock = g.at + 10 * MINUTE + 1000
  const blobBefore = store.get(PENDING)
  const tooLate = await rejects(() => xs.sendXSwap(g, client(async () => { outs++; return g.built.txid }), LTC))
  await pause(80)
  check('H40 Retry sends the same bytes again while the review is ten minutes old at most (XSWAP_RETRY_MAX_AGE_MS), written to the in-flight ledger first, flagged and dated now; a second later it is refused in the words decided, which claim nothing, and the record and the ledger are left exactly as they were',
    xs.XSWAP_RETRY_MAX_AGE_MS === 600_000 && inTime === null && outs === 1 && onItsWay?.failed === true && onItsWay.swap === true && onItsWay.ts === g.at + 10 * MINUTE && dated === g.at + 10 * MINUTE &&
      tooLate instanceof xs.XSwapRefused && tooLate.message === RETRY_WORDS && refused(tooLate) && xlog.findXSwap('ltc', g.built.txid)?.state === 'sent' && store.get(PENDING) === blobBefore && entryOf('ltc', g.built.txid)?.ts === dated,
    `${said(inTime)} | ${outs} sent | ${said(tooLate).slice(0, 60)}`)

  // a clock set back
  await fresh()
  const back = await prepare('ltc>btc')
  clock -= 2 * MINUTE
  let early = 0
  const fromTheFuture = await rejects(() => xs.sendXSwap(back, client(async () => { early++; return back.built.txid }), LTC))
  const nothingYet = xlog.findXSwap('ltc', back.built.txid) === undefined && pendingUtxo('ltc').length === 0
  clock += 2 * MINUTE
  await rejects(() => xs.sendXSwap(back, client(async () => { throw new Error(NO_ANSWER) }), LTC))
  await pause(80)
  clock -= 2 * MINUTE
  const retryFromTheFuture = await rejects(() => xs.sendXSwap(back, client(async () => { early++; return back.built.txid }), LTC))
  clock += 2 * MINUTE
  check('H41 a review dated after the clock (the device\'s clock was set back) is too old, not brand new: a first try is refused with nothing recorded, and a Retry is refused like one past its ten minutes',
    xs.xswapReviewAge(back, back.at - 1) === Infinity && refused(fromTheFuture, { cls: xs.XSwapRefused, re: /more than a minute old/ }) && nothingYet && retryFromTheFuture instanceof xs.XSwapRefused && retryFromTheFuture.message === RETRY_WORDS && early === 0,
    `${said(fromTheFuture).slice(0, 50)} | ${said(retryFromTheFuture).slice(0, 50)} | ${early} sent`)

  // a row the swap network has reported: the coin's own data service decides about the ledger
  const reported = async (seen, minutes) => {
    await fresh()
    const { p } = await unanswered('btc>ltc', BTC)
    await xlog.updateXSwap('btc', p.built.txid, { state: 'seen' }, sec.storeSession())
    await sec.securePersisted('pending')
    const blob = store.get(PENDING)
    clock += minutes * MINUTE
    let sent = 0
    const asks = []
    const got = await xs.sendXSwap(p, client(async () => { sent++; return p.built.txid }, async (id) => { asks.push(id); if (seen instanceof Error) throw seen; return seen }), BTC).then((v) => v, (e) => e)
    await pause(80)
    return { ok: got === p.built.txid, sent, asks: asks.join() === p.built.txid, entry: entryOf('btc', p.built.txid), untouched: store.get(PENDING) === blob, row: xlog.findXSwap('btc', p.built.txid)?.state }
  }
  const f = { shown: await reported(true, 3), notShown: await reported(false, 3), cantTell: await reported(new Error('no provider answered'), 3), lateNotShown: await reported(false, 11), lateCantTell: await reported(new Error('no provider answered'), 11), lateShown: await reported(true, 11) }
  check('H42 Retry on a swap the swap network has reported asks the coin\'s own data service, once: if it shows the transaction the ledger\'s flag is cleared and nothing is sent, at any age of the review; if it doesn\'t or can\'t tell, the same bytes go out again inside the ten minutes; past them the id is returned and the ledger is not written at all',
    Object.values(f).every((r) => r.ok && r.asks && r.row === 'seen') && f.shown.sent === 0 && f.shown.entry?.failed !== true && f.lateShown.sent === 0 && f.lateShown.entry?.failed !== true &&
      f.notShown.sent === 1 && f.notShown.entry?.failed !== true && f.cantTell.sent === 1 && f.lateNotShown.sent === 0 && f.lateNotShown.untouched && f.lateNotShown.entry?.failed === true &&
      f.lateCantTell.sent === 0 && f.lateCantTell.untouched && f.lateCantTell.entry?.failed === true,
    big(Object.fromEntries(Object.entries(f).map(([k, r]) => [k, `${r.sent} sent, ${r.entry?.failed === true ? 'flagged' : 'clear'}${r.untouched ? ', unwritten' : ''}`]))))

  // one swap server alone makes a payout up after a try that never left
  await fresh()
  const { p: lied } = await unanswered('btc>ltc', BTC)
  await sec.securePersisted('pending')
  const ledgerBlob = store.get(PENDING)
  tell(0, { [lied.built.txid]: stageOf(xlog.findXSwap('btc', lied.built.txid), 'paid') })
  clock += MINUTE
  const told = await poll(service(false))
  await pause(80)
  const ledgerAfterPoll = store.get(PENDING) === ledgerBlob
  let liedOuts = 0
  const liedRetry = await rejects(() => xs.sendXSwap(lied, client(async () => { liedOuts++; return lied.built.txid }, async () => false), BTC))
  check('H42b one swap server alone saying "paid" of a swap whose only try got no answer: the status check takes the word for the row and never writes the ledger, and Retry does not take it for the bytes having left: the data service doesn\'t show them, so they go out',
    told.changed?.[0]?.state === 'paid' && count('status', 1) === 0 && ledgerAfterPoll && liedRetry === null && liedOuts === 1, `${told.changed?.[0]?.state}, ledger ${ledgerAfterPoll ? 'unwritten' : 'WRITTEN'}, ${liedOuts} sent`)

  // a lock while the coin's data service is asked about a reported swap: the try belongs to the unlock it began under
  const LOCKED_WORDS = /^The wallet has been locked since this swap was prepared, so it stopped before sending it\. Start the swap again\.$/
  const lockedRetry = async (meanwhile) => {
    await fresh()
    const { p } = await unanswered('btc>ltc', BTC)
    const firstTs = entryOf('btc', p.built.txid)?.ts
    await xlog.updateXSwap('btc', p.built.txid, { state: 'seen' }, sec.storeSession())
    await sec.securePersisted('pending')
    clock += 3 * MINUTE
    let outs = 0
    let atLock = null
    const e = await rejects(() => xs.sendXSwap(p, client(async () => { outs++; return p.built.txid }, async () => {
      await meanwhile()
      atLock = store.get(PENDING)
      return false
    }), BTC))
    await pause(80)
    const left = pendingUtxo('btc')
    return { e, outs, untouched: store.get(PENDING) === atLock, left: left.length, entry: left.find((x) => x.txid === p.built.txid), firstTs }
  }
  const sameWallet = await lockedRetry(() => relock())
  const otherWallet = await lockedRetry(async () => { sec.clearSecureStore(); store.clear(); await sec.unlockSecureStore(OTHER_MN) })
  check('H42c Retry on a reported swap whose data service answers after a lock and unlock (or after an erase and another wallet\'s restore) is refused as locked, in words that claim nothing about the first try: nothing goes out, the in-flight ledger is not written (the earlier try\'s entry stays as it was, flagged and dated by that try), and the other wallet\'s ledger gets no entry of this one\'s swap',
    [sameWallet, otherWallet].every((r) => refused(r.e, { cls: xs.XSwapRefused, re: LOCKED_WORDS }) && !CLAIMS.test(said(r.e)) && r.outs === 0 && r.untouched) &&
      sameWallet.left === 1 && sameWallet.entry?.failed === true && sameWallet.entry.ts === sameWallet.firstTs && otherWallet.left === 0 && !store.has(PENDING),
    big({ same: `${said(sameWallet.e).slice(0, 50)} | ${sameWallet.outs} out | ${sameWallet.untouched ? 'unwritten' : 'WRITTEN'} | ${sameWallet.left} entries`, other: `${said(otherWallet.e).slice(0, 50)} | ${otherWallet.outs} out | ${otherWallet.left} entries` }))

  // a swap the status check could not find
  await fresh()
  const { p: l1 } = await unanswered('btc>ltc', BTC)
  await xlog.updateXSwap('btc', l1.built.txid, { state: 'lost' }, sec.storeSession())
  clock += 45 * MINUTE
  let lostOuts = 0
  const oldReview = await rejects(() => xs.sendXSwap(l1, client(async () => { lostOuts++; return l1.built.txid }), BTC))
  const stillLost = xlog.findXSwap('btc', l1.built.txid)?.state
  const l2 = await prepare('btc>ltc')
  let atSend = null
  const reopened = await rejects(() => xs.sendXSwap(l2, client(async () => { lostOuts++; atSend = { row: xlog.findXSwap('btc', l2.built.txid)?.state, entry: { ...entryOf('btc', l2.built.txid) } }; return l2.built.txid }), BTC))
  await pause(80)
  check('H43 a swap the wallet could not find: Retry with the old review is refused, in words that point at the swap network\'s tracker and claim nothing either way; the same swap reviewed again is the same bytes, and that fresh review puts the row back to "sent" BEFORE they go out, as a later try, flagged and dated now',
    refused(oldReview, { cls: xs.XSwapRefused, re: /tracker/ }) && !CLAIMS.test(said(oldReview)) && stillLost === 'lost' && l2.built.txid === l1.built.txid && l2.built.hex === l1.built.hex && l2.at === clock && reopened === null && lostOuts === 1 &&
      atSend?.row === 'sent' && atSend.entry.failed === true && atSend.entry.ts === clock && xlog.findXSwap('btc', l1.built.txid)?.state === 'sent' && xlog.followedXSwaps().length === 1 && entryOf('btc', l1.built.txid)?.failed !== true,
    `${said(oldReview).slice(0, 60)} | same bytes ${l2.built.txid === l1.built.txid} | ${said(reopened)} | at send ${atSend?.row}`)
  await fresh()
  const { p: l3 } = await unanswered('btc>ltc', BTC)
  await xlog.updateXSwap('btc', l3.built.txid, { state: 'lost' }, sec.storeSession())
  await xlog.updateXSwap('btc', l3.built.txid, { final: true }, sec.storeSession())
  clock += 45 * MINUTE
  const l4 = await prepare('btc>ltc')
  let finalOuts = 0
  const settled = await rejects(() => xs.sendXSwap(l4, client(async () => { finalOuts++; return l4.built.txid }), BTC))
  check('H43b ...and when the row can\'t be put back (it is settled for good) nothing is sent, and the refusal claims nothing either', l4.built.txid === l3.built.txid && refused(settled, { cls: xs.XSwapRefused, re: /tracker/ }) && !CLAIMS.test(said(settled)) && finalOuts === 0 && xlog.findXSwap('btc', l3.built.txid)?.final === true, said(settled))
  // the review that may reopen it is a fresh one: a minute old at most, not the ten minutes a Retry of a sent row gets
  await fresh()
  const { p: l5 } = await unanswered('btc>ltc', BTC)
  await xlog.updateXSwap('btc', l5.built.txid, { state: 'lost' }, sec.storeSession())
  clock += 45 * MINUTE
  const l6 = await prepare('btc>ltc')
  await sec.securePersisted('pending')
  const ledgerBefore = store.get(PENDING)
  let staleOuts = 0
  const NOT_FOUND_BEFORE = /^The wallet couldn['\u2019]t find this swap on the network earlier, and this review is too old to send it again\. Review the swap again to send it\./
  clock = l6.at + 61_000
  const at61s = await rejects(() => xs.sendXSwap(l6, client(async () => { staleOuts++; return l6.built.txid }), BTC))
  clock = l6.at + 9 * MINUTE
  const at9min = await rejects(() => xs.sendXSwap(l6, client(async () => { staleOuts++; return l6.built.txid }), BTC))
  await pause(80)
  check('H43c ...and the fresh review must be fresh: the same swap reviewed again and sent 61 seconds or 9 minutes later (inside the ten minutes a Retry of a sent row gets) is refused in the words for a swap not found before, which claim nothing; nothing goes out, the row stays "not found" and the in-flight ledger is not written',
    l6.built.txid === l5.built.txid && [at61s, at9min].every((e) => refused(e, { cls: xs.XSwapRefused, re: NOT_FOUND_BEFORE }) && !CLAIMS.test(said(e))) && staleOuts === 0 &&
      xlog.findXSwap('btc', l5.built.txid)?.state === 'lost' && store.get(PENDING) === ledgerBefore, `${said(at61s).slice(0, 60)} | ${said(at9min).slice(0, 60)} | ${staleOuts} out | row ${xlog.findXSwap('btc', l5.built.txid)?.state}`)

  // the same swap reviewed again while its row is "sent", and once the network has reported it
  await fresh()
  const { p: s1 } = await unanswered('btc>ltc', BTC)
  clock += 31 * MINUTE
  const s2 = await prepare('btc>ltc')
  let again = 0
  const sentAgain = await rejects(() => xs.sendXSwap(s2, client(async () => { again++; return s2.built.txid }), BTC))
  await pause(80)
  const redated = entryOf('btc', s1.built.txid)
  const tooOld = await rejects(() => xs.sendXSwap(s1, client(async () => { again++; return s1.built.txid }), BTC))
  await xlog.updateXSwap('btc', s1.built.txid, { state: 'swapping' }, sec.storeSession())
  clock += 20 * MINUTE
  const s3 = await prepare('btc>ltc')
  const pastSent = await rejects(() => xs.sendXSwap(s3, client(async () => { again++; return s3.built.txid }, async () => false), BTC))
  check('H44 the same swap reviewed again, half an hour after a try that got no answer, is a later try by its record, not a first one: its fresh review is sent (the first review is far too old), the record stays one, and the ledger\'s entry is dated by this try; reviewed once more after the network reported the swap, with the data service not showing it, it is sent again too',
    s2.built.txid === s1.built.txid && s3.built.txid === s1.built.txid && sentAgain === null && redated?.ts === s2.at && redated.failed !== true && tooOld instanceof xs.XSwapRefused && tooOld.message === RETRY_WORDS && pastSent === null && again === 2 &&
      xlog.xswaps().length === 1 && xlog.findXSwap('btc', s1.built.txid)?.state === 'swapping' && xlog.findXSwap('btc', s1.built.txid).ts === s1.at, `${said(sentAgain)} | ${said(tooOld).slice(0, 40)} | ${said(pastSent)} | ${again} sent`)

  // a list this build may not write, and a row it can't read
  await fresh()
  const n1 = await prepare('btc>ltc')
  await rewriteList((blob) => ({ ...blob, v: 2 }))
  let newerOuts = 0
  const firstNewer = await rejects(() => xs.sendXSwap(n1, client(async () => { newerOuts++; return n1.built.txid }), BTC))
  const noTrace = pendingUtxo('btc').length === 0
  await fresh()
  const { p: n2 } = await unanswered('btc>ltc', BTC)
  await rewriteList((blob) => ({ ...blob, v: 2 }))
  clock += 2 * MINUTE
  const retryNewer = await rejects(() => xs.sendXSwap(n2, client(async () => { newerOuts++; return n2.built.txid }), BTC))
  check('H45 a list a newer version of the wallet wrote stops a first try and a Retry alike, before anything is sent, in the record\'s own words, which never say "nothing was sent" (of a Retry that would be a guess); the ledger keeps the earlier try',
    firstNewer instanceof xs.XSwapRefused && firstNewer.message === xlog.XSWAPS_NEWER && retryNewer instanceof xs.XSwapRefused && retryNewer.message === xlog.XSWAPS_NEWER && refused(firstNewer) && !CLAIMS.test(xlog.XSWAPS_NEWER) && newerOuts === 0 && noTrace &&
      entryOf('btc', n2.built.txid)?.failed === true, `${said(firstNewer).slice(0, 50)} | ${newerOuts} sent`)
  await fresh()
  const { p: u1 } = await unanswered('btc>ltc', BTC)
  await rewriteList((blob) => ({ ...blob, list: blob.list.map((r) => ({ ...r, state: 'dormant' })) }))
  clock += 2 * MINUTE
  let unreadOuts = 0
  const retryUnread = await rejects(() => xs.sendXSwap(u1, client(async () => { unreadOuts++; return u1.built.txid }), BTC))
  const u2 = await prepare('btc>ltc')
  const freshUnread = await rejects(() => xs.sendXSwap(u2, client(async () => { unreadOuts++; return u2.built.txid }), BTC))
  await pause(80)
  await xlog.syncXSwaps()
  const kept = sec.secureGet('xswaps').list
  check('H45b a row for this very swap that this build can\'t read (another version wrote a state it doesn\'t know): Retry is refused, and so is the same swap reviewed again, which would otherwise go out as a first try and write a new row over the other version\'s; neither is told "nothing was sent", and the row is still there as it was',
    u2.built.txid === u1.built.txid && [retryUnread, freshUnread].every((e) => e instanceof xs.XSwapRefused && e.message === xlog.XSWAP_UNREADABLE) && refused(retryUnread) && !CLAIMS.test(xlog.XSWAP_UNREADABLE) && unreadOuts === 0 && kept.length === 1 && kept[0].state === 'dormant' &&
      kept[0].txid === u1.built.txid, `${said(retryUnread).slice(0, 50)} | ${unreadOuts} sent | on disk: ${kept.map((r) => r.state).join()}`)
  // the same once the in-flight ledger has forgotten the try: nothing but the unreadable row says this swap was ever sent
  await pendingLib.dropPending(entryOf('btc', u1.built.txid))
  await pause(80)
  const forgotten = pendingUtxo('btc').length === 0
  const retryForgotten = await rejects(() => xs.sendXSwap(u1, client(async () => { unreadOuts++; return u1.built.txid }), BTC))
  check('H45c ...and with the in-flight ledger\'s entry gone too, a Retry with that old review is still refused in those words: read as a first try it would be told its review is too old and that "nothing was sent", of a swap another version of the wallet has on record',
    forgotten && retryForgotten instanceof xs.XSwapRefused && retryForgotten.message === xlog.XSWAP_UNREADABLE && unreadOuts === 0, said(retryForgotten).slice(0, 70))

  // the row has gone (another window's write covered it) and the in-flight ledger still knows the swap
  await fresh()
  const { p: c1 } = await unanswered('btc>ltc', BTC)
  const firstTry = c1.at
  await rewriteList((blob) => ({ ...blob, list: [] }))
  clock += 2 * MINUTE
  let backOuts = 0
  const afterLoss = await rejects(() => xs.sendXSwap(c1, client(async () => { backOuts++; throw new Error(REFUSES) }), BTC))
  await pause(80)
  const putBack = xlog.findXSwap('btc', c1.built.txid)
  check('H46 Retry after the row was lost to another window\'s write is still a later try: the in-flight ledger holds the swap, so the row is put back as it was signed, dated by the try the ledger remembers, the bytes go out, and a refusal of them is not "nothing was sent"',
    afterLoss instanceof UtxoBroadcastError && afterLoss.definite === false && !CLAIMS.test(said(afterLoss)) && backOuts === 1 && putBack?.state === 'sent' && putBack.ts === firstTry && putBack.memo === c1.built.memo && putBack.vault === c1.built.toAddress &&
      putBack.minimum === c1.minimum && putBack.refundAddress === c1.built.refundAddress && entryOf('btc', c1.built.txid)?.failed === true, `${said(afterLoss).slice(0, 70)} | row ${putBack?.state ?? 'none'}`)
  await fresh()
  const c2 = await prepare('btc>ltc')
  await asOther(async (o) => {
    o.secureSet('pending', [{ kind: 'utxo', chainId: 'btc', txid: c2.built.txid, to: c2.built.toAddress, ts: clock, account: 'seed', swap: true, failed: true }])
    await o.securePersisted('pending')
  })
  const unaware = pendingUtxo('btc').length === 0
  const elsewhere = await rejects(() => xs.sendXSwap(c2, client(async () => { throw new Error(REFUSES) }), BTC))
  await pause(80)
  check('H46b ...and the ledger is read again from storage for that: when another window sent these bytes and this one had not heard, a refusal here is still a later try\'s, and the row is put back',
    unaware && elsewhere instanceof UtxoBroadcastError && elsewhere.definite === false && !CLAIMS.test(said(elsewhere)) && xlog.findXSwap('btc', c2.built.txid)?.state === 'sent', said(elsewhere).slice(0, 70))

  // a first try: the row must be in storage when the bytes go out, and still there afterwards
  await fresh()
  const d1 = await prepare('btc>ltc')
  const realSet = globalThis.localStorage.setItem
  let covered = 0
  globalThis.localStorage.setItem = (k, v) => {
    store.set(k, String(v))
    // another window's older copy of the list lands right behind this window's record
    if (k === KEY && covered === 0) { covered++; store.set(k, EMPTY_LIST) }
  }
  let coveredOuts = 0
  const notKept = await rejects(() => xs.sendXSwap(d1, client(async () => { coveredOuts++; return d1.built.txid }), BTC))
  globalThis.localStorage.setItem = realSet
  await pause(80)
  check('H47 a first try whose record was stored and then covered by another window\'s older copy is not sent: "stored" is not enough, the row is read back from storage first; nothing went out, so this refusal may say so, and no in-flight entry is left',
    covered === 1 && refused(notKept, { cls: xs.XSwapRefused, re: /Nothing was sent/ }) && coveredOuts === 0 && pendingUtxo('btc').length === 0 && xlog.findXSwap('btc', d1.built.txid) === undefined, `${said(notKept).slice(0, 70)} | ${coveredOuts} sent`)
  const during = async (answer) => {
    await fresh()
    const p = await prepare('btc>ltc')
    const e = await rejects(() => xs.sendXSwap(p, client(async () => {
      // while the bytes are on their way, another window's older copy of the list lands
      await sec.securePersisted('xswaps')
      store.set(KEY, EMPTY_LIST)
      if (answer instanceof Error) throw answer
      return p.built.txid
    }), BTC))
    await pause(80)
    await relock()
    return { e, row: xlog.findXSwap('btc', p.built.txid)?.state ?? 'none' }
  }
  const d = { clean: await during(null), unanswered: await during(new Error(NO_ANSWER)), refusedOutright: await during(new Error(REFUSES)) }
  check('H47b a row covered while the bytes were on their way is put back once the broadcast returns, after a clean send and after one that got no answer (in storage: read after a lock); after an outright refusal of the first try there is nothing to keep',
    d.clean.e === null && d.clean.row === 'sent' && d.unanswered.e instanceof UtxoBroadcastError && d.unanswered.e.definite === false && d.unanswered.row === 'sent' && d.refusedOutright.e instanceof UtxoBroadcastError && d.refusedOutright.e.definite === true &&
      d.refusedOutright.row === 'none', `${d.clean.row}, ${d.unanswered.row}, ${d.refusedOutright.row}`)
  const laterTry = async (answer, meanwhile) => {
    await fresh()
    const { p } = await unanswered('btc>ltc', BTC)
    clock += 2 * MINUTE
    const e = await rejects(() => xs.sendXSwap(p, client(async () => {
      await sec.securePersisted('xswaps')
      await meanwhile()
      if (answer instanceof Error) throw answer
      return p.built.txid
    }), BTC))
    await pause(80)
    await relock()
    return `${e === null ? 'sent' : e instanceof UtxoBroadcastError && e.definite === false ? 'unclear' : said(e)}, row ${xlog.findXSwap('btc', p.built.txid)?.state ?? 'none'}`
  }
  // another window's older copy of the list lands; another window's status check calls the swap not found
  const coverIt = async () => { store.set(KEY, EMPTY_LIST) }
  const callItLost = () => rewriteList((blob) => ({ ...blob, list: blob.list.map((r) => ({ ...r, state: 'lost' })) }))
  const l = {
    coveredClean: await laterTry(null, coverIt), coveredUnanswered: await laterTry(new Error(NO_ANSWER), coverIt), coveredRefused: await laterTry(new Error(REFUSES), coverIt),
    lostClean: await laterTry(null, callItLost), lostUnanswered: await laterTry(new Error(NO_ANSWER), callItLost),
  }
  check('H47c a later try keeps its record whatever comes back: a row covered while the bytes were on their way is put back after a clean send, after no answer and after a refusal (a refused later try may still be out), and a row another window\'s status check called not found meanwhile is followed again, since nothing follows a swap from "not found"',
    l.coveredClean === 'sent, row sent' && l.coveredUnanswered === 'unclear, row sent' && l.coveredRefused === 'unclear, row sent' && l.lostClean === 'sent, row sent' && l.lostUnanswered === 'unclear, row sent', big(l))
  plainWords('H48')
})

await group('H4', async () => {
  // progress
  const stateOf = (name) => xlog.findXSwap(S(name).rec.from, S(name).rec.txid)?.state
  const rowNamed = (name) => xlog.findXSwap(S(name).rec.from, S(name).rec.txid)
  await fresh()
  const session = sec.storeSession()
  const started = clock
  const TX = S('paid btc>ltc').rec.txid
  xlog.recordXSwap(rowFor('paid btc>ltc'), session)
  const never = service(false)
  clock = started + 29 * MINUTE
  const early = await poll(never)
  const s29 = stateOf('paid btc>ltc')
  clock = started + 31 * MINUTE
  world.down = [true, true]
  const blind = await poll(never)
  const sBlind = stateOf('paid btc>ltc')
  world.down = [false, false]
  clock += MINUTE
  world.over[0].status = () => new Response('unavailable', { status: 503 })
  world.over[1].status = () => new Response('bad id', { status: 400 })
  const refusedAnswer = await poll(never)
  const sRefused = stateOf('paid btc>ltc')
  world.over = [{}, {}]
  check('H21 a swap the network doesn\'t know stays "sent": for the first half hour whatever anyone would say, and after it while the swap network can\'t be reached or answers with an error; the coin\'s own data service is not asked in any of the three',
    [s29, sBlind, sRefused].every((s) => s === 'sent') && [early, blind, refusedAnswer].every(quietRound) && never.asks.length === 0, `${[s29, sBlind, sRefused].join()}, data service asked ${never.asks.length} times`)
  clock += MINUTE
  const once = await poll(never)
  const afterOne = rowNamed('paid btc>ltc')
  const firstAt = clock
  clock += 5 * MINUTE
  const between = await poll(never)
  const asksBetween = never.asks.length
  clock += 5 * MINUTE
  const gone = await poll(never)
  check('H22 "could not be found" needs all of it: after half an hour BOTH swap servers say they have never seen the id, and the coin\'s own data service says so twice, ten minutes apart; the first time is written on the row and decides nothing, and it is not asked in between',
    quietRound(once) && afterOne?.state === 'sent' && afterOne.unseenAt === firstAt && quietRound(between) && asksBetween === 1 && never.asks.length === 2 && never.asks.every((a) => a.from === 'btc' && a.txid === TX) && never.asks[1].at - never.asks[0].at === 10 * MINUTE &&
      stateOf('paid btc>ltc') === 'lost' && gone.changed.length === 1 && gone.changed[0].txid === TX && gone.changed[0].state === 'lost' && count('status', 1) >= 3,
    `${afterOne?.state} with the first "never seen" noted: ${afterOne?.unseenAt === firstAt}; then ${stateOf('paid btc>ltc')}, data service asked ${never.asks.length} times`)
  const statusAsks = count('status')
  const idle = await poll(never)
  const sameMoment = count('status') - statusAsks
  clock += 6 * HOUR - 1000
  await poll(never)
  const justBefore = count('status') - statusAsks
  clock += 1000
  await poll(never)
  const sixOn = count('status') - statusAsks
  await relock()
  await poll(never)
  const nextUnlock = count('status') - statusAsks
  check('H22b a swap that could not be found is still followed, cheaply: nothing more is asked for six hours, then both swap servers once, and once more at the next unlock; the data service is not asked again while they still say the same',
    quietRound(idle) && idle.next === 6 * HOUR && sameMoment === 0 && justBefore === 0 && sixOn === 2 && nextUnlock === 4 && never.asks.length === 2 && stateOf('paid btc>ltc') === 'lost' && xlog.followedXSwaps().length === 1 && xlog.unfinishedXSwaps().length === 0,
    `${sameMoment}, ${justBefore}, ${sixOn}, ${nextUnlock} status questions; next in ${idle.next / HOUR} h`)

  // one swap server's "never seen" decides nothing
  await fresh()
  xlog.recordXSwap(rowFor('paid btc>ltc'), sec.storeSession())
  clock += 31 * MINUTE
  const lone = service(false)
  const twice = async () => { await poll(lone); clock += 10 * MINUTE; await poll(lone); clock += 10 * MINUTE; return stateOf('paid btc>ltc') }
  world.over[0].status = silent
  const firstSilent = await twice()
  const secondAsked = count('status', 1)
  world.over = [{}, {}]
  world.over[1].status = silent
  const secondSilent = await twice()
  world.over[1].status = () => refusal(F.statusBadId)
  const secondRefuses = await twice()
  world.over[1].status = () => json({})
  const secondEmpty = await twice()
  check('H22c one swap server\'s "never seen" decides nothing, however often it is said: with the other one silent, refusing, or answering something that is no status, the row stays "sent", no first "never seen" is noted, and the coin\'s data service is not asked',
    [firstSilent, secondSilent, secondRefuses, secondEmpty].every((s) => s === 'sent') && lone.asks.length === 0 && secondAsked >= 2 && rowNamed('paid btc>ltc').unseenAt === undefined, `${[firstSilent, secondSilent, secondRefuses, secondEmpty].join()}; data service asked ${lone.asks.length} times`)

  // one operator's refusal does not end a status read
  await fresh()
  xlog.recordXSwap(rowFor('paid btc>ltc'), sec.storeSession())
  world.over[0].status = () => refusal(F.statusBadId)
  world.statuses[S('paid btc>ltc').rec.txid] = S('paid btc>ltc').answer
  const pastOne = await poll()
  const afterPastOne = [stateOf('paid btc>ltc'), count('status', 0), count('status', 1)]
  await fresh()
  xlog.recordXSwap(rowFor('paid btc>ltc'), sec.storeSession())
  for (const o of world.over) o.status = () => refusal(F.statusBadId)
  clock += 31 * MINUTE
  const pastBoth = await poll(async () => false)
  check('H22e a status read goes on past one operator\'s refusal (the network\'s own, as recorded for an id it couldn\'t parse): the second operator knows the swap and the row moves to "paid"; with both refusing nothing changes, the round ends quietly, and a refusal is never taken for "not known"',
    afterPastOne.join() === 'paid,1,1' && pastOne.changed?.length === 1 && F.statusBadId.status === 400 && typeof JSON.parse(F.statusBadId.text).code === 'number' &&
      stateOf('paid btc>ltc') === 'sent' && quietRound(pastBoth) && count('status', 0) === 1 && count('status', 1) === 1, `${afterPastOne.join()} | ${stateOf('paid btc>ltc')}`)

  // A first operator that lags (or lies) can't hold a row an hour old where it is: the second is asked too, and
  // the reading furthest along moves the row; never back (audit 2026-12-16, core-4: a two-hour-old swap stayed
  // "swapping" through six rounds while the second operator, never asked, showed it paid).
  const stalled = async (label, { state = 'swapping', age = 2 * HOUR, first, second }) => {
    await fresh()
    const r = rowOf({ txid: txidOf(`h22f ${label}`), ts: clock - age, state })
    xlog.recordXSwap(r, sec.storeSession())
    tell(0, first === 'never' ? {} : { [r.txid]: stageOf(r, first) })
    tell(1, second === 'never' ? {} : { [r.txid]: stageOf(r, second) })
    const round = await poll()
    const now = xlog.findXSwap(r.from, r.txid)
    return `${now?.state}${now?.outId !== undefined ? '+out' : ''} [${count('status', 0)},${count('status', 1)}]${round?.changed?.length > 0 ? ' changed' : ''}`
  }
  const stuck = {
    'swapping, two hours old; the first says swapping, the second paid': await stalled('swapping', { first: 'swapping', second: 'paid' }),
    'swapping, two hours old; the first has never seen it, the second shows it paid': await stalled('never', { first: 'never', second: 'paid' }),
    'seen, two hours old; the first says paying, the second paid (the reading furthest along)': await stalled('furthest', { state: 'seen', first: 'paying', second: 'paid' }),
    'seen, two hours old; the first says paying, the second swapping': await stalled('first further', { state: 'seen', first: 'paying', second: 'swapping' }),
    'paying, two hours old; both behind it (seen, then swapping)': await stalled('behind', { state: 'paying', first: 'seen', second: 'swapping' }),
    'swapping, an hour old to the minute; the first says swapping, the second paid': await stalled('an hour', { age: HOUR, first: 'swapping', second: 'paid' }),
    'swapping, 59 minutes old; the first says swapping (the second is not asked)': await stalled('young', { age: 59 * MINUTE, first: 'swapping', second: 'paid' }),
    'swapping, two hours old; the first shows it paid (the second is not asked)': await stalled('first paid', { first: 'paid', second: 'swapping' }),
  }
  const stuckWant = {
    'swapping, two hours old; the first says swapping, the second paid': 'paid+out [1,1] changed',
    'swapping, two hours old; the first has never seen it, the second shows it paid': 'paid+out [1,1] changed',
    'seen, two hours old; the first says paying, the second paid (the reading furthest along)': 'paid+out [1,1] changed',
    'seen, two hours old; the first says paying, the second swapping': 'paying [1,1] changed',
    'paying, two hours old; both behind it (seen, then swapping)': 'paying [1,1]',
    'swapping, an hour old to the minute; the first says swapping, the second paid': 'paid+out [1,1] changed',
    'swapping, 59 minutes old; the first says swapping (the second is not asked)': 'swapping [1,0]',
    'swapping, two hours old; the first shows it paid (the second is not asked)': 'paid+out [1,0] changed',
  }
  const stuckOff = Object.keys(stuckWant).filter((k) => stuck[k] !== stuckWant[k]).map((k) => `${k}: ${stuck[k]}`)
  check('H22f a swap an hour old that the network has shown is asked of the second operator too when the first says it is still under way or has never seen it, and the reading furthest along moves the row, in one round: a first operator stuck at "swapping", or that has forgotten the swap, no longer holds a paid swap unfinished; a reading behind the row moves nothing; a younger swap, and one the first shows ended, ask the first alone as before',
    stuckOff.length === 0, stuckOff.join(' | '))

  await fresh()
  xlog.recordXSwap(rowFor('paid btc>ltc'), sec.storeSession())
  world.statuses[S('paid btc>ltc').rec.txid] = (() => { const a = copy(S('paid btc>ltc').answer); a.stages.inbound_finalised.completed = false; return a })()
  await poll()
  const wasSeen = stateOf('paid btc>ltc')
  world.statuses = {}
  const forgetful = service(false)
  clock += 45 * MINUTE
  const forgot = await poll(forgetful)
  clock += 10 * MINUTE
  const forgotAgain = await poll(forgetful)
  check('H22d only a swap still "sent" can become "could not be found": one the network has shown once stays as it was when both operators later answer "not known", and the data service is not asked about it',
    wasSeen === 'seen' && stateOf('paid btc>ltc') === 'seen' && quietRound(forgot) && quietRound(forgotAgain) && forgetful.asks.length === 0, `${wasSeen}, ${stateOf('paid btc>ltc')}`)

  // every recorded ending, read through the whole path
  await fresh()
  const names = ['paid btc>ltc', 'paid ltc>btc', 'paid doge>btc', 'paid ltc>doge, no fee', 'refunded btc', 'refunded ltc', 'refunded doge', 'part btc', 'paying btc>tron']
  for (const n of names) {
    xlog.recordXSwap(rowFor(n), sec.storeSession())
    world.statuses[S(n).rec.txid] = S(n).answer
  }
  clock += 2 * MINUTE
  const changed = []
  const perRound = []
  const waits = []
  for (let i = 0; i < 3; i++) {
    const from = asked.length
    const r = await poll()
    changed.push(...r.changed)
    perRound.push(new Set(statusAsksSince(from).map((q) => q.tail.toLowerCase())).size)
    waits.push(r.next)
    clock += r.next
  }
  await pause(80)
  const got = Object.fromEntries(names.map((n) => [n, xlog.findXSwap(S(n).rec.from, S(n).rec.txid)]))
  const idOf = (n, start) => S(n).answer.out_txs.find((o) => o.memo.startsWith(start) && !/^0+$/.test(o.id)).id.toLowerCase()
  const wantState = { 'paid btc>ltc': 'paid', 'paid ltc>btc': 'paid', 'paid doge>btc': 'paid', 'paid ltc>doge, no fee': 'paid', 'refunded btc': 'refunded', 'refunded ltc': 'refunded', 'refunded doge': 'refunded', 'part btc': 'part', 'paying btc>tron': 'paying' }
  const offState = names.filter((n) => got[n]?.state !== wantState[n]).map((n) => `${n}: ${got[n]?.state}`)
  check('H23 nine recorded swaps, asked about four to a round with five seconds between the rounds, each end as recorded: four paid, three refunded, one part paid and part refunded, one still being paid',
    offState.length === 0 && changed.length === 9 && perRound.join() === '4,4,1' && waits[0] === 5000 && waits[1] === 5000, `${offState.join(', ')}; ${changed.length} changed; rows per round ${perRound.join()}; waits ${waits.join()}`)
  check('H23b ...with the payout\'s id on the paid ones, the refund\'s on the refunded ones, both on the part one, and the requests asked by id',
    names.filter((n) => wantState[n] === 'paid' || wantState[n] === 'part').every((n) => got[n]?.outId?.toLowerCase() === idOf(n, 'OUT:')) && names.filter((n) => wantState[n] === 'refunded' || wantState[n] === 'part').every((n) => got[n]?.refundId?.toLowerCase() === idOf(n, 'REFUND:')) &&
      got['paying btc>tron']?.outId === undefined && names.every((n) => asked.some((r) => r.kind === 'status' && r.tail.toLowerCase() === S(n).rec.txid)), big(Object.values(got).map((r) => [r?.state, r?.outId?.slice(0, 6), r?.refundId?.slice(0, 6)])))
  check('H23c none of it made the swap network\'s address one the wallet has paid', ['btc', 'ltc', 'doge'].every((c) => sentToAddresses(c).length === 0))
  clock += 30_000
  const mark = asked.length
  const second = await poll()
  const later = statusAsksSince(mark)
  await relock()
  check('H24 a later round changes nothing and asks only about the one still open, the first operator alone; the endings are in storage',
    quietRound(second) && later.length === 1 && later[0].server === 0 && later[0].tail.toLowerCase() === S('paying btc>tron').rec.txid && xlog.unfinishedXSwaps().length === 1 && xlog.followedXSwaps().length === 1 &&
      xlog.findXSwap('btc', S('paid btc>ltc').rec.txid)?.state === 'paid' && xlog.findXSwap('btc', S('part btc').rec.txid)?.refundId !== undefined, `${later.length} asked`)

  // one failed row never stops the others; a failure changes nothing
  await fresh()
  for (const n of ['paid btc>ltc', 'refunded ltc', 'paid doge>btc']) {
    xlog.recordXSwap(rowFor(n), sec.storeSession())
    world.statuses[S(n).rec.txid] = S(n).answer
  }
  const broken = S('refunded ltc').rec.txid
  for (const i of [0, 1]) world.over[i].status = (_p, tail) => (tail.toLowerCase() === broken ? silent() : json(world.statuses[tail.toLowerCase()]))
  const mixed = await poll()
  world.over = [{}, {}]
  world.over[0].status = (_p, tail) => (tail.toLowerCase() === broken ? json({ tx: { id: broken.toUpperCase() }, stages: { inbound_observed: { completed: true }, inbound_finalised: { completed: true } }, planned_out_txs: 'nonsense' }) : json(UNKNOWN))
  clock += MINUTE
  const viaSecond = await poll()
  check('H25 one swap the network can\'t be asked about doesn\'t stop the others, and is left as it was; and when the first operator\'s answer about it can\'t be read, the second one\'s is used',
    mixed.changed?.length === 2 && mixed.changed.every((r) => r.state === 'paid') && viaSecond.changed?.length === 1 && viaSecond.changed[0].state === 'refunded' && stateOf('paid btc>ltc') === 'paid' && stateOf('paid doge>btc') === 'paid',
    `${mixed.changed?.map((r) => r.state).join()} | ${viaSecond.changed?.map((r) => r.state).join()}`)

  // finished with nothing planned: only for a swap an hour old, and only from both operators
  await fresh()
  const t0 = clock
  const NONE = S('none').rec.txid
  xlog.recordXSwap(rowFor('none', { refundAddress: deriveAt(BTC, 0, 1).address }), sec.storeSession())
  world.statuses[NONE] = S('none').answer
  clock = t0 + 59 * MINUTE
  await poll()
  const at59 = stateOf('none')
  const only0 = count('status', 1)
  clock = t0 + 64 * MINUTE
  const hourOn = await poll()
  check('H26 "finished, nothing to pay" is believed only for a swap an hour old, and only when both operators say it: at 59 minutes the first one\'s word shows as swapping and the second isn\'t asked; past the hour both are asked, both say it, and the row reads none',
    at59 === 'swapping' && only0 === 0 && stateOf('none') === 'none' && hourOn.changed?.length === 1 && count('status', 1) === 1, `${at59}, ${stateOf('none')}`)
  const alone = async (second) => {
    await fresh()
    const from = clock
    xlog.recordXSwap(rowFor('none', { refundAddress: deriveAt(BTC, 0, 1).address }), sec.storeSession())
    tell(0, { [NONE]: S('none').answer })
    world.over[1].status = second
    const seen = []
    for (const minutes of [59, 61, 120, 600]) {
      clock = from + minutes * MINUTE
      await poll()
      seen.push(stateOf('none'))
    }
    return seen.join()
  }
  const lonely = [await alone(() => json(UNKNOWN)), await alone(silent), await alone(() => refusal(F.statusBadId))]
  check('H26b one operator alone saying "finished, nothing to pay" never ends a row, at any age: with the other saying "not known", silent or refusing, the row reads swapping at 59 minutes, at 61, at two hours and at ten',
    lonely.every((s) => s === 'swapping,swapping,swapping,swapping'), lonely.join(' | '))

  // the unlock the round belongs to
  await fresh()
  const old = sec.storeSession()
  xlog.recordXSwap(rowFor('paid btc>ltc'), old)
  world.statuses[S('paid btc>ltc').rec.txid] = S('paid btc>ltc').answer
  await settle()
  await relock()
  const before = asked.length
  const stale = await xs.pollXSwaps({ txSeen: async () => false, now: () => clock }, old).then((v) => v, (e) => e)
  await pause(80)
  check('H27 a round begun under an earlier unlock asks nothing, writes nothing, and names no time to come back at', stateOf('paid btc>ltc') === 'sent' && quietRound(stale) && stale.next === null && asked.length === before, `${stateOf('paid btc>ltc')}, ${stale instanceof Error ? said(stale) : big(stale)}`)
  // an answer that arrives after a lock, or after another wallet was restored, lands nowhere
  await fresh()
  xlog.recordXSwap(rowFor('paid btc>ltc'), sec.storeSession())
  await settle()
  let answer
  world.over[0].status = () => new Promise((resolve) => { answer = () => resolve(json(S('paid btc>ltc').answer)) })
  const out = poll()
  await pause(30)
  await relock()
  const blob = store.get(KEY)
  answer()
  const afterLock = await out
  await pause(80)
  const lockedOut = [stateOf('paid btc>ltc'), store.get(KEY) === blob]
  const out2 = poll()
  await pause(30)
  sec.clearSecureStore()
  store.clear()
  await sec.unlockSecureStore('legal winner thank year wave sausage worth useful legal winner thank yellow')
  answer()
  const afterErase = await out2
  await pause(80)
  check('H27b a status answer that comes back after a lock and unlock changes nothing and writes nothing; after an erase and another wallet\'s restore it reaches no list at all',
    quietRound(afterLock) && afterLock.next === null && lockedOut.join() === 'sent,true' && quietRound(afterErase) && xlog.xswaps().length === 0 && !store.has(KEY), `${lockedOut.join()} | ${xlog.xswaps().length} rows in the other wallet`)
  // a lock and unlock (or an erase and another wallet's restore) that lands while the round settles its FIRST row
  const crossing = async (meanwhile) => {
    await fresh()
    const born = clock
    // two sent swaps both servers have never seen, half an hour on, and one the wallet could not find that both
    // servers now show paid: settling each of the three would ask the coin's own data service
    const newer = rowOf({ txid: txidOf('h27d newer'), ts: born })
    const older = rowOf({ txid: txidOf('h27d older'), ts: born - MINUTE })
    const notFound = rowOf({ txid: txidOf('h27d not found'), ts: born - 3 * DAY, state: 'lost' })
    for (const r of [notFound, older, newer]) xlog.recordXSwap(r, sec.storeSession())
    await sec.securePersisted('xswaps')
    tellBoth({ [notFound.txid]: stageOf(notFound, 'paid') })
    clock = born + 31 * MINUTE
    const asks = []
    let atLock = null
    const seen = async (_from, txid) => {
      asks.push(txid)
      if (asks.length === 1) { await meanwhile(); atLock = store.get(KEY) }
      return false
    }
    const r = await poll(seen)
    await pause(80)
    await xlog.syncXSwaps()
    return { r, asks, first: newer.txid, untouched: store.get(KEY) === atLock, rows: xlog.xswaps().map((x) => `${x.state}${x.unseenAt === undefined ? '' : ' noted'}`).join() }
  }
  const crossedLock = await crossing(() => relock())
  const crossedErase = await crossing(async () => { sec.clearSecureStore(); store.clear(); await sec.unlockSecureStore(OTHER_MN) })
  check('H27d a round of three due swaps (two sent swaps both servers have never seen, one not found that both now show paid) across which a lock and unlock lands, or an erase and another wallet\'s restore, while the FIRST is being settled: the coin\'s data service is asked about that first swap alone and about no other, nothing is written after the lock, and the round names no time to come back',
    [crossedLock, crossedErase].every((c) => quietRound(c.r) && c.r.next === null && c.asks.join() === c.first && c.untouched) && crossedLock.rows === 'sent,sent,lost' && crossedErase.rows === '' && !store.has(KEY),
    big({ lock: `${crossedLock.asks.length} asked, ${crossedLock.untouched ? 'unwritten' : 'WRITTEN'}, rows ${crossedLock.rows}`, erase: `${crossedErase.asks.length} asked, ${crossedErase.untouched ? 'unwritten' : 'WRITTEN'}, rows ${crossedErase.rows || 'none'}` }))
  // whatever storage holds under the list's name, a round ends quietly
  await fresh()
  xlog.recordXSwap(rowFor('paid btc>ltc'), sec.storeSession())
  const shape = copy(sec.secureGet('xswaps').list[0])
  const odd = [null, 0, 'x', [], [shape], { v: 1 }, { v: 1, list: null }, { v: 1, list: {} }, { v: 2, list: [shape] }, { v: 1, list: [null, 1, 'a', [], {}, shape] },
    { v: 1, list: [{ ...shape, to: '__proto__' }, { ...shape, state: 'constructor' }, { ...shape, from: 'toString' }] }, { v: 1, list: [{ ...shape, ts: 1e308 }, { ...shape, ts: -1 }, { ...shape, amount: 5 }] },
    { v: 1, list: [shape, shape, { ...shape, state: 'paid' }] }]
  const stopped = []
  for (const [i, v] of odd.entries()) {
    sec.secureSet('xswaps', v)
    const r = await poll()
    if (r instanceof Error || r === null || !Array.isArray(r.changed)) stopped.push(`${i}: ${said(r)}`)
  }
  check(`H27c whatever storage holds under the list's name (${odd.length} values: no list, rubbish, a newer version's list, names of built-in properties, impossible figures, one swap three times), a round ends with an answer and never a throw`, stopped.length === 0, stopped.join(' | '))
})

await group('H4 not found, nothing paid', async () => {
  // "could not be found" and "finished, nothing paid": how a row gets there, and how it leaves
  const entryOf = (c, txid) => pendingUtxo(c).find((e) => e.txid === txid)
  const rowOfP = (p) => xlog.findXSwap(p.from, p.built.txid)
  const noAnswer = async (pair, chain) => {
    const p = await prepare(pair)
    await rejects(() => xs.sendXSwap(p, client(async () => { throw new Error(NO_ANSWER) }), chain))
    await pause(80)
    return p
  }

  // the half hour runs from the LAST try
  await fresh()
  const a = await noAnswer('btc>ltc', BTC)
  const t0 = a.at
  clock = t0 + 9 * MINUTE
  await rejects(() => xs.sendXSwap(a, client(async () => { throw new Error(NO_ANSWER) }), BTC))
  await pause(80)
  clock = t0 + 11 * MINUTE
  const past = await rejects(() => xs.sendXSwap(a, client(async () => a.built.txid), BTC))
  const svcA = service(false)
  const looks = {}
  for (const m of [31, 38]) {
    clock = t0 + m * MINUTE
    await poll(svcA)
    looks[m] = `${rowOfP(a).state} ${svcA.asks.length}`
  }
  clock = t0 + 39 * MINUTE
  await poll(svcA)
  looks[39] = `${rowOfP(a).state} ${svcA.asks.length} ${rowOfP(a).unseenAt === clock}`
  clock = t0 + 49 * MINUTE
  const lostA = await poll(svcA)
  check('H50 the half hour runs from the LAST try, by the in-flight ledger: a swap first tried at 0 and again at minute 9 is not looked for at 31 or 38 (the data service isn\'t even asked); at 39 the first "never seen" is noted, and at 49 the second makes it "could not be found"',
    past instanceof xs.XSwapRefused && looks[31] === 'sent 0' && looks[38] === 'sent 0' && looks[39] === 'sent 1 true' && rowOfP(a).state === 'lost' && svcA.asks.length === 2 && lostA.changed?.[0]?.state === 'lost' && entryOf('btc', a.built.txid)?.ts === t0 + 9 * MINUTE,
    `${big(looks)} then ${rowOfP(a).state}`)
  // the same swap reviewed again and sent a minute before the check
  await fresh()
  const b = await noAnswer('btc>ltc', BTC)
  clock = b.at + 31 * MINUTE
  const b2 = await prepare('btc>ltc')
  await xs.sendXSwap(b2, client(async () => b2.built.txid), BTC)
  await pause(80)
  const svcB = service(false)
  clock += MINUTE
  const soon = await poll(svcB)
  const heldAt = `${rowOfP(b).state} ${svcB.asks.length}`
  check('H50b ...and a fresh review of the same bytes, sent at minute 31, is a try like any other: the check a minute later leaves the row alone, though the row itself is 32 minutes old and both swap servers say "never seen"',
    b2.built.txid === b.built.txid && quietRound(soon) && heldAt === 'sent 0' && count('status', 1) >= 1, heldAt)

  // the first "never seen" is on the row: a lock keeps it, any other answer clears it
  await fresh()
  xlog.recordXSwap(rowFor('paid btc>ltc'), sec.storeSession())
  const TX = S('paid btc>ltc').rec.txid
  const row = () => xlog.findXSwap('btc', TX)
  clock += 31 * MINUTE
  const svcC = service(false)
  await poll(svcC)
  const noted = row().unseenAt
  await pause(80)
  await relock()
  clock += 4 * MINUTE
  await poll(svcC)
  const afterUnlock = `${row().state} ${svcC.asks.length} ${row().unseenAt === noted}`
  clock += 6 * MINUTE
  const acrossLock = await poll(svcC)
  check('H51 the first "never seen" is kept on the row, so a lock doesn\'t start the count again: the unlock\'s own check four minutes on doesn\'t ask the data service, and the second answer ten minutes after the first settles it; two questions in all',
    noted === clock - 10 * MINUTE && afterUnlock === 'sent 1 true' && acrossLock.changed?.[0]?.state === 'lost' && svcC.asks.length === 2, `${afterUnlock} then ${row().state}, ${svcC.asks.length} questions`)
  await fresh()
  xlog.recordXSwap(rowFor('paid btc>ltc'), sec.storeSession())
  clock += 31 * MINUTE
  const answers = [false, new Error('no provider answered'), false, true]
  const svcD = service((n) => answers[n - 1])
  const trail = []
  for (let i = 0; i < 4; i++) {
    await poll(svcD)
    trail.push(`${row().state}${row().unseenAt === undefined ? '' : ' noted'}${row().shown === true ? ' shown' : ''}`)
    clock += 10 * MINUTE
  }
  await poll(svcD)
  clock += DAY
  await relock()
  await poll(svcD)
  check('H51b any other answer clears it: "never seen", then "couldn\'t tell", then "never seen" again is one "never seen", not two; and once the data service has shown the transaction that is written on the row, the swap can no longer be called not found, and the service is never asked about it again, at the next unlock either',
    trail.join(' | ') === 'sent noted | sent | sent noted | sent shown' && svcD.asks.length === 4 && row().state === 'sent' && row().shown === true, `${trail.join(' | ')}; ${svcD.asks.length} questions`)
  // a note on the row is not a change of state
  await fresh()
  xlog.recordXSwap(rowFor('paid btc>ltc'), sec.storeSession())
  clock += 31 * MINUTE
  const notedOnly = await poll(service(false))
  const hasNote = row().unseenAt !== undefined
  clock += 10 * MINUTE
  const shownOnly = await poll(service(true))
  const hasShown = row().shown === true
  await fresh()
  xlog.recordXSwap(rowFor('paid btc>ltc', { state: 'lost' }), sec.storeSession())
  clock += 14 * DAY
  const finalOnly = await poll(service(false))
  check('H58 a round that only writes a note on a row (the first "never seen", "its own network shows it", "settled for good") reports no change: the caller hears of a swap only when its state moved',
    quietRound(notedOnly) && hasNote && quietRound(shownOnly) && hasShown && quietRound(finalOnly) && row().final === true, `${hasNote} ${hasShown} ${row().final === true}`)
  // "couldn't tell" is not asked again at once
  await fresh()
  xlog.recordXSwap(rowFor('paid btc>ltc'), sec.storeSession())
  const born = clock
  clock += 31 * MINUTE
  const svcE = service(new Error('no provider answered'))
  await follow(born + 2 * HOUR, svcE)
  const firstHours = svcE.asks.map((q) => (q.at - born) / MINUTE)
  await follow(born + DAY, svcE)
  const dayOne = svcE.asks.length
  const closest = svcE.asks.reduce((least, q, i, all) => (i === 0 ? least : Math.min(least, q.at - all[i - 1].at)), Infinity)
  await follow(born + 4 * DAY, svcE)
  const laterDays = svcE.asks.slice(dayOne).map((q) => Math.floor((q.at - born) / DAY))
  check('H51c after "couldn\'t tell" (a hidden network\'s answer too: the caller refuses before asking anyone), within one unlock, the data service is tried again no sooner than ten minutes on, on the swap\'s first day, and once a day after it (that wait is the unlock\'s own memory, not the row\'s: a new unlock may ask once more); the row waits as "sent" all along',
    firstHours.join() === '31,41,51,64.5,74.5,84.5,94.5,104.5,114.5' && closest === 10 * MINUTE && laterDays.length >= 2 && laterDays.length <= 3 && new Set(laterDays).size === laterDays.length && row().state === 'sent' && row().unseenAt === undefined,
    `first two hours at minutes ${firstHours.join()}; ${dayOne} on day one; then on days ${laterDays.join()}`)
  // the device's clock set back after the first "never seen" was noted
  await fresh()
  xlog.recordXSwap(rowFor('paid btc>ltc'), sec.storeSession())
  const tBack = clock
  const svcSetBack = service(false)
  clock = tBack + 50 * MINUTE
  await poll(svcSetBack)
  const notedAhead = row().unseenAt
  clock = tBack + 40 * MINUTE
  const backRound = await poll(svcSetBack)
  const reNoted = row().unseenAt
  clock = tBack + 50 * MINUTE
  const tenOn = await poll(svcSetBack)
  const backAsks = svcSetBack.asks.map((q) => (q.at - tBack) / MINUTE).join()
  check('H51d a first "never seen" dated after the clock (the clock was set back since it was noted) counts as none: the round after the clock went back asks the data service at once and dates the note again by the clock as it now is, and the second "never seen" ten minutes after that settles it (a note left dated ahead would hold the swap unasked until the clock caught up)',
    notedAhead === tBack + 50 * MINUTE && quietRound(backRound) && backAsks === '50,40,50' && reNoted === tBack + 40 * MINUTE && tenOn.changed?.[0]?.state === 'lost' && row().state === 'lost',
    `noted at minute ${(notedAhead - tBack) / MINUTE}; data service asked at minutes ${backAsks}; note then at minute ${reNoted === undefined ? 'none' : (reNoted - tBack) / MINUTE}; then ${row().state}`)
  // the device's clock set back after a "couldn't tell"
  await fresh()
  xlog.recordXSwap(rowFor('paid btc>ltc'), sec.storeSession())
  const tUnsure = clock
  const svcUnsure = service((n) => (n === 1 ? new Error('no provider answered') : false))
  clock = tUnsure + 50 * MINUTE
  await poll(svcUnsure)
  const afterUnsure = row().unseenAt
  clock = tUnsure + 40 * MINUTE
  await poll(svcUnsure)
  check('H51e a "couldn\'t tell" remembered at a time after the clock (the clock was set back since) holds nothing back: the round after the clock went back asks the data service at once, and its "never seen" is noted by the clock as it now is',
    afterUnsure === undefined && svcUnsure.asks.map((q) => (q.at - tUnsure) / MINUTE).join() === '50,40' && row().state === 'sent' && row().unseenAt === tUnsure + 40 * MINUTE,
    `data service asked at minutes ${svcUnsure.asks.map((q) => (q.at - tUnsure) / MINUTE).join()}; note ${row().unseenAt === undefined ? 'none' : `at minute ${(row().unseenAt - tUnsure) / MINUTE}`}`)

  // a send of this swap under way in this window
  await fresh()
  const u = await noAnswer('btc>ltc', BTC)
  clock = u.at + 31 * MINUTE
  // The next read of the swap list from storage waits until it is let go: a send caught between
  // beginning and writing anything. Gives the function that lets it go.
  const holdNextRead = () => {
    const realDecrypt = crypto.subtle.decrypt.bind(crypto.subtle)
    let armed = store.get(KEY).split('.')[1]
    let letGo
    const gate = new Promise((r) => { letGo = r })
    crypto.subtle.decrypt = async (...args) => {
      if (armed !== null && Buffer.from(args[2]).toString('base64') === armed) { armed = null; await gate }
      return realDecrypt(...args)
    }
    return () => { letGo(); crypto.subtle.decrypt = realDecrypt }
  }
  let release = () => {}
  let underWay = null
  let midOuts = 0
  let second
  try {
    await poll(service(false))
    clock += 10 * MINUTE
    const u2 = await prepare('btc>ltc')
    second = await Promise.race([pause(3000).then(() => 'still waiting'), poll(async () => {
      // As the data service answers "never seen" a second time, the user confirms a fresh review of the
      // same swap. That send has only begun: it is reading the list, and has written nothing yet.
      release = holdNextRead()
      underWay = xs.sendXSwap(u2, client(async () => { midOuts++; return u2.built.txid }), BTC)
      return false
    })])
  } finally {
    release()
  }
  const duringSend = rowOfP(u).state
  const sentAfter = underWay === null ? null : await underWay.then((v) => v, (e) => e)
  await pause(80)
  check('H52 a swap is never called not found while a send of it is under way in this window, and that is asked in the same turn as the write: with the send still reading the list (nothing in the ledger yet) the second "never seen" changes nothing, and the send goes out to a row that is "sent"',
    quietRound(second) && duringSend === 'sent' && sentAfter === u.built.txid && midOuts === 1 && rowOfP(u).state === 'sent', `${second?.changed?.map((r) => r.state).join() || 'no change'} | ${duringSend} | ${said(sentAfter instanceof Error ? sentAfter : null)}`)

  // a send that began before the round did
  await fresh()
  const w = await noAnswer('btc>ltc', BTC)
  clock = w.at + 31 * MINUTE
  const w2 = await prepare('btc>ltc')
  const svcW = service(false)
  let early
  let wOut
  release = holdNextRead()
  try {
    wOut = xs.sendXSwap(w2, client(async () => w2.built.txid), BTC)
    await pause(20)
    early = await Promise.race([pause(3000).then(() => 'still waiting'), poll(svcW)])
  } finally {
    release()
  }
  const wSent = await wOut.then((v) => v, (e) => e)
  await pause(80)
  check('H52b ...and it is asked before anyone is bothered: with a send of the swap already under way when the round begins, the coin\'s data service is not asked about it and no "never seen" is noted',
    quietRound(early) && svcW.asks.length === 0 && wSent === w.built.txid && rowOfP(w).state === 'sent' && rowOfP(w).unseenAt === undefined, `${early === 'still waiting' ? early : 'ended'}; data service asked ${svcW.asks.length} times`)
  // another window sends the bytes again while the data service is answering
  await fresh()
  const x = await noAnswer('btc>ltc', BTC)
  clock = x.at + 31 * MINUTE
  await poll(service(false))
  clock += 10 * MINUTE
  const sentElsewhere = await poll(async () => {
    await asOther(async (o) => {
      await o.refreshSecure('pending')
      o.secureSet('pending', (o.secureGet('pending') ?? []).map((e) => ({ ...e, ts: clock })))
      await o.securePersisted('pending')
    })
    return false
  })
  check('H52c the in-flight ledger is read again from storage after the data service has answered: a try another window of the wallet made meanwhile holds the row at "sent", though this window had heard "never seen" twice',
    quietRound(sentElsewhere) && rowOfP(x).state === 'sent' && entryOf('btc', x.built.txid)?.ts === clock, rowOfP(x).state)
  // an erase and another wallet's restore that land while the status check reads the in-flight ledger again
  await fresh()
  xlog.recordXSwap(rowFor('paid btc>ltc'), sec.storeSession())
  // a ledger on disk, so that the re-read reaches storage: an old try of another payment
  await pendingLib.recordPending({ kind: 'utxo', chainId: 'btc', txid: txidOf('h52d another payment'), to: stranger(BTC, 52), ts: clock - HOUR, account: 'seed' })
  await sec.securePersisted('pending')
  await sec.securePersisted('xswaps')
  clock += 40 * MINUTE
  const svcErased = service(false)
  const plainGet = globalThis.localStorage.getItem
  let erasedAt = null
  let restored = Promise.resolve()
  globalThis.localStorage.getItem = (k) => {
    if (k === PENDING && erasedAt === null) {
      // the erase lands as the ledger is read, and the next wallet's restore finishes while it is decrypted
      erasedAt = sec.storeSession()
      sec.clearSecureStore()
      store.clear()
      restored = sec.unlockSecureStore(OTHER_MN)
    }
    return plainGet(k)
  }
  let erasedRound
  try {
    erasedRound = await poll(svcErased)
  } finally {
    globalThis.localStorage.getItem = plainGet
  }
  await restored
  await pause(80)
  check('H52d an erase and another wallet\'s restore that land while the status check reads the in-flight ledger again (the last thing it does before it asks the coin\'s data service): the data service is asked nothing about the erased wallet\'s swap, and the other wallet gets no record of it',
    erasedAt !== null && sec.storeSession() > erasedAt && quietRound(erasedRound) && svcErased.asks.length === 0 && xlog.xswaps().length === 0 && !store.has(KEY),
    `erased during the re-read: ${erasedAt !== null}; data service asked ${svcErased.asks.length} time(s)`)

  // the first operator has never seen it, the second shows it paid
  await fresh()
  xlog.recordXSwap(rowFor('paid ltc>btc'), sec.storeSession())
  const P2 = S('paid ltc>btc').rec.txid
  tell(1, { [P2]: S('paid ltc>btc').answer })
  const svcF = service(false)
  clock += 29 * MINUTE
  const young = await poll(svcF)
  const youngAsks = count('status', 1)
  clock += 2 * MINUTE
  const split = await poll(svcF)
  check('H53 when the first operator has never seen a swap and the second shows it paid, the row is not "could not be found": inside the half hour the second isn\'t asked at all, past it the second is asked and its word moves the row to paid; the data service is not asked',
    quietRound(young) && youngAsks === 0 && split.changed?.[0]?.state === 'paid' && split.changed[0].outId !== undefined && svcF.asks.length === 0, `${split.changed?.[0]?.state}, data service asked ${svcF.asks.length} times`)

  // leaving "could not be found"
  await fresh()
  const g = await noAnswer('btc>ltc', BTC)
  const svcG = service(false)
  const firstRun = await follow(g.at + 2 * HOUR, svcG)
  await sec.securePersisted('pending')
  const ledger = store.get(PENDING)
  const paid = stageOf(rowOfP(g), 'paid')
  const stays = []
  const round = async (seen) => { clock += 6 * HOUR; const r = await poll(seen); stays.push(`${rowOfP(g).state}${r.changed?.length ? '!' : ''}`); return r }
  tell(0, { [g.built.txid]: paid })
  await round(service(true))
  world.over = [{}, {}]
  tell(1, { [g.built.txid]: paid })
  await round(service(true))
  tellBoth({ [g.built.txid]: paid })
  await round(service(false))
  await round(service(new Error('no provider answered')))
  tell(1, { [g.built.txid]: stageOf(rowOfP(g), 'paid', txidOf('another payout').toUpperCase()) })
  await round(service(true))
  tell(1, { [g.built.txid]: stageOf(rowOfP(g), 'refunded') })
  await round(service(true))
  const stillLost = stays.join()
  tellBoth({ [g.built.txid]: paid })
  const svcBack = service(true)
  const leaves = await round(svcBack)
  await pause(80)
  const leftAs = rowOfP(g)
  check('H54 a row that could not be found leaves that ending only when BOTH swap servers agree where the swap stands AND the coin\'s own data service shows the deposit: one server alone (either one), both with the data service saying "never seen" or unable to tell, and the two differing in the payout\'s id or in the ending all leave it as it is',
    firstRun.length === 1 && firstRun[0].state === 'lost' && stillLost === 'lost,lost,lost,lost,lost,lost' && leaves.changed?.length === 1 && leaves.changed[0].state === 'paid' && leftAs.state === 'paid' && leftAs.outId === paid.out_txs[0].id && leftAs.shown === true &&
      svcBack.asks.length === 1 && xlog.followedXSwaps().length === 0, `${stillLost} then ${leftAs.state}`)
  check('H54b so the caller hears of one swap twice, "could not be found" and later "paid", hours apart; and none of those rounds wrote the in-flight ledger', firstRun[0].txid === leaves.changed?.[0]?.txid && store.get(PENDING) === ledger)
  // a status never puts a row back to "sent", and a lost row can pass to a stage on the way
  await fresh()
  const h = await noAnswer('btc>ltc', BTC)
  await follow(h.at + 2 * HOUR, service(false))
  const wasLost = rowOfP(h).state
  tellBoth({ [h.built.txid]: stageOf(rowOfP(h), 'seen') })
  clock += 6 * HOUR
  const found = await poll(service(true))
  world.over = [{}, {}]
  clock += 10 * MINUTE
  const unseenAgain = await poll(service(false))
  check('H54c a deposit that turns up later is followed again from where it stands: both servers and the data service showing it move the row from "could not be found" to "seen", an unfinished row once more; and both servers saying "never seen" afterwards move nothing back',
    wasLost === 'lost' && found.changed?.[0]?.state === 'seen' && quietRound(unseenAgain) && rowOfP(h).state === 'seen' && xlog.unfinishedXSwaps().length === 1, `${wasLost} > ${found.changed?.[0]?.state} > ${rowOfP(h).state}`)

  // a deposit its own network has already shown is not asked about again on the way out
  await fresh()
  xlog.recordXSwap(rowFor('paid btc>ltc', { state: 'lost' }), sec.storeSession())
  clock += 15 * DAY
  await poll(service(true))
  const wasShown = row().shown === true && row().state === 'lost'
  tellBoth({ [TX]: S('paid btc>ltc').answer })
  clock += 6 * HOUR
  const svcOut = service(false)
  const out = await poll(svcOut)
  check('H54d once the coin\'s own network has shown the deposit (written on the row), the row leaves "could not be found" on both servers\' word alone: the data service is never asked twice about a transaction it has shown',
    wasShown && out.changed?.[0]?.state === 'paid' && svcOut.asks.length === 0, `${row().state}, data service asked ${svcOut.asks.length} times`)

  // "finished, nothing paid" can be left for a payout or a refund both servers show
  await fresh()
  const NONE = S('none').rec.txid
  const noneRow = () => xlog.findXSwap('btc', NONE)
  xlog.recordXSwap(rowFor('none', { refundAddress: deriveAt(BTC, 0, 1).address }), sec.storeSession())
  world.statuses[NONE] = S('none').answer
  clock += 2 * HOUR
  const ended = await poll()
  const refund = stageOf(noneRow(), 'refunded')
  const kept = []
  const turn = async () => { clock += 6 * HOUR; const r = await poll(service(false)); kept.push(noneRow().state); return r }
  tell(0, { [NONE]: refund })
  await turn()
  world.over = [{}, {}]
  tell(1, { [NONE]: refund })
  await turn()
  tellBoth({ [NONE]: stageOf(noneRow(), 'swapping') })
  await turn()
  tellBoth({ [NONE]: refund })
  const refunded = await turn()
  check('H55 a row that finished with nothing paid leaves that ending only for a payout or refund BOTH servers show alike: one alone (either one) changes nothing, nor do both saying the swap is under way again; then both show the refund and the row is refunded, with its id',
    ended.changed?.[0]?.state === 'none' && kept.join() === 'none,none,none,refunded' && refunded.changed?.[0]?.refundId === refund.out_txs[0].id && xlog.followedXSwaps().length === 0, kept.join())

  // "finished, nothing paid" needs its hour from "could not be found" too
  await fresh()
  xlog.recordXSwap(rowFor('none', { refundAddress: deriveAt(BTC, 0, 1).address, state: 'lost' }), sec.storeSession())
  tellBoth({ [NONE]: S('none').answer })
  clock += 45 * MINUTE
  const tooSoon = await poll(service(true))
  await pause(80)
  await relock()
  clock += 16 * MINUTE
  const hourOn = await poll(service(false))
  check('H55b a swap called not found at 40 minutes that both servers then show as finished with nothing paid, and its own network shows, is not ended a second time before its hour: at 45 minutes it reads as under way, and at 61, both still saying so, it is "nothing paid" (the data service is not asked again: it has shown the deposit)',
    tooSoon.changed?.[0]?.state === 'swapping' && hourOn.changed?.[0]?.state === 'none' && noneRow().shown === true, `${tooSoon.changed?.[0]?.state} then ${hourOn.changed?.[0]?.state}`)
  // settled for good only by a check made two weeks on that still says the same
  const settles = async (state, at, world2, seen) => {
    await fresh()
    const made = clock
    xlog.recordXSwap(rowFor('none', { refundAddress: deriveAt(BTC, 0, 1).address, state }), sec.storeSession())
    if (state === 'none') world.statuses[NONE] = S('none').answer
    world2?.()
    clock = made + at
    const svc = service(seen)
    await poll(svc)
    const row = noneRow()
    const final = row.final === true
    await pause(80)
    await relock()
    const from = asked.length
    await poll(svc)
    return `${row.state}${final ? ' final' : ''}, ${statusAsksSince(from).length} asked next unlock, data service ${svc.asks.length}`
  }
  const twoWeeks = 14 * DAY
  const f = {
    lostEarly: await settles('lost', twoWeeks - MINUTE, null, false),
    lost: await settles('lost', twoWeeks, null, false),
    lostOneSilent: await settles('lost', twoWeeks + DAY, () => { world.over[1].status = silent }, false),
    lostCantTell: await settles('lost', twoWeeks + DAY, null, new Error('hidden')),
    lostButShown: await settles('lost', twoWeeks + DAY, null, true),
    noneEarly: await settles('none', twoWeeks - MINUTE, null, false),
    none: await settles('none', twoWeeks, null, false),
    noneOneSilent: await settles('none', twoWeeks + DAY, () => { world.over[0].status = silent }, false),
  }
  check('H56 a row is settled for good, and no longer asked about, only by a check made fourteen days or more after it was recorded that still says the same: for "could not be found", both swap servers and the coin\'s data service (asked once then; and never again once it has shown the transaction, which also keeps the row from ever being settled as not found); for "nothing paid", both swap servers. A minute short of that, one server silent, or a data service that can\'t tell or now shows it: still followed, at any age',
    f.lostEarly === 'lost, 2 asked next unlock, data service 0' && f.lost === 'lost final, 0 asked next unlock, data service 1' && f.lostOneSilent === 'lost, 2 asked next unlock, data service 0' && f.lostCantTell === 'lost, 2 asked next unlock, data service 2' &&
      f.lostButShown === 'lost, 2 asked next unlock, data service 1' && f.noneEarly === 'none, 2 asked next unlock, data service 0' && f.none === 'none final, 0 asked next unlock, data service 0' && f.noneOneSilent === 'none, 2 asked next unlock, data service 0', big(f))

  // paid, refunded and part are frozen: not even asked about
  await fresh()
  xlog.recordXSwap(rowFor('paid btc>ltc'), sec.storeSession())
  world.statuses[S('paid btc>ltc').rec.txid] = S('paid btc>ltc').answer
  await poll()
  const paidRow = xlog.findXSwap('btc', S('paid btc>ltc').rec.txid)
  tellBoth({ [paidRow.txid]: stageOf(paidRow, 'refunded') })
  const mark = asked.length
  clock += DAY
  const later = await poll(service(true))
  await relock()
  const nextUnlock = await poll(service(true))
  check('H57 a paid row is frozen: both servers saying "refunded" a day later change nothing, because a row that ended in a payout is not asked about again, in this unlock or the next, and the round names no time to come back',
    paidRow.state === 'paid' && quietRound(later) && later.next === null && quietRound(nextUnlock) && statusAsksSince(mark).length === 0 && xlog.findXSwap('btc', paidRow.txid).state === 'paid' && xlog.findXSwap('btc', paidRow.txid).refundId === undefined)
})

await group('H4 pace and cost', async () => {
  // the pace, and what a swap costs the servers it asks
  const made = (label, o = {}) => rowOf({ txid: txidOf(`pace ${label}`), ...o })
  const paceAt = async (age, o = {}) => {
    await fresh()
    const r = made('one', { ts: clock - age, state: 'swapping', ...o })
    xlog.recordXSwap(r, sec.storeSession())
    world.statuses[r.txid] = stageOf(r, 'swapping')
    const first = await poll()
    const again = asked.length
    clock += first.next === null ? DAY : first.next - 1000
    await poll()
    const early = statusAsksSince(again).length
    clock += 1000
    await poll()
    const whenDue = statusAsksSince(again).length
    return `${first.next === null ? 'not again' : first.next / 1000}${early === 0 ? '' : ' ASKED EARLY'}${(first.next === null ? whenDue === 0 : whenDue >= 1) ? '' : ' NOT AS DUE'}`
  }
  const paces = {
    new: await paceAt(0), '59 min': await paceAt(59 * MINUTE), '1 h': await paceAt(HOUR), '23 h': await paceAt(23 * HOUR), '1 d': await paceAt(DAY), '6 d': await paceAt(6 * DAY), '7 d': await paceAt(7 * DAY),
    '29 d': await paceAt(29 * DAY), '30 d': await paceAt(30 * DAY), 'a year': await paceAt(365 * DAY), 'dated an hour ahead': await paceAt(-HOUR), 'not found': await paceAt(3 * DAY, { state: 'lost' }), 'nothing paid': await paceAt(40 * DAY, { state: 'none' }),
  }
  check('H60 each swap is asked about at a pace set by its own age, and never before it is due: every 30 seconds in its first hour, every 5 minutes to a day, every 30 minutes to a week, every 6 hours to 30 days, then once per unlock; a row dated ahead of the clock counts as new; one that could not be found or paid nothing, every 6 hours',
    big(paces) === big({ new: '30', '59 min': '30', '1 h': '300', '23 h': '300', '1 d': '1800', '6 d': '1800', '7 d': '21600', '29 d': '21600', '30 d': 'not again', 'a year': 'not again', 'dated an hour ahead': '30', 'not found': '21600', 'nothing paid': '21600' }), big(paces))
  await fresh()
  const nothing = await poll()
  const oldOnes = Array.from({ length: 3 }, (_, i) => made(`once ${i}`, { ts: clock - (40 + i) * DAY, state: 'paying' }))
  for (const r of oldOnes) xlog.recordXSwap(r, sec.storeSession())
  const onceEach = await poll()
  // rounds: the first operator's questions (from an hour old the second is asked as well while the first
  // has never seen a swap the row shows under way, as here: audit 2026-12-16, core-4)
  const askedOnce = count('status', 0)
  const bothOnce = count('status', 1)
  clock += 10 * DAY
  const idle = await poll()
  await relock()
  await poll()
  check('H60b with nothing followed a round asks nothing and names no time; rows over 30 days old are asked about once in an unlock (by both operators, since the first has never seen them), after which the round names no time either, and once more at the next unlock',
    quietRound(nothing) && nothing.next === null && onceEach.next === null && askedOnce === 3 && bothOnce === 3 && quietRound(idle) && idle.next === null && count('status', 0) === 6 && count('status', 1) === 6,
    `${askedOnce} asked (${bothOnce} of the second operator), then ${count('status', 0) - askedOnce} at the next unlock`)

  // the clock set back in the middle of an unlock
  await fresh()
  xlog.recordXSwap(made('clock'), sec.storeSession())
  await poll()
  clock -= HOUR
  const before = count('status')
  const setBack = await poll()
  check('H60c a clock set back during an unlock doesn\'t leave a swap unwatched until the clock catches up: the swap is asked about at the next round, and every 30 seconds from there',
    count('status') === before + 1 && setBack.next === 30_000, `${count('status') - before} asked; next ${setBack.next}`)

  // ten old swaps and one new one
  await fresh()
  const born = clock
  const old = Array.from({ length: 10 }, (_, i) => made(`old ${i}`, { ts: born - (i + 2) * DAY, state: 'swapping' }))
  for (const r of old) {
    xlog.recordXSwap(r, sec.storeSession())
    world.statuses[r.txid] = stageOf(r, 'swapping')
  }
  const fresh1 = made('new', { ts: born })
  xlog.recordXSwap(fresh1, sec.storeSession())
  const perRound = []
  const waits = []
  for (let i = 0; i < 3; i++) {
    const from = asked.length
    const r = await poll()
    // the swaps a round asked about, in the order it asked: an old one still under way is asked of both
    // operators (audit 2026-12-16, core-4), and is one swap all the same
    perRound.push([...new Set(statusAsksSince(from).map((q) => q.tail.toLowerCase()))])
    waits.push(r.next)
    clock += r.next
  }
  const firstRound = perRound[0].join() === [fresh1, old[0], old[1], old[2]].map((r) => r.txid).join()
  const onceAll = new Set(perRound.flat()).size === 11 && perRound.flat().length === 11
  world.statuses[fresh1.txid] = stageOf(fresh1, 'seen')
  await follow(born + HOUR + 10_000, service(false))
  // the rounds that asked about a swap: its questions to the first operator
  const per = (r) => asked.filter((q) => q.kind === 'status' && q.server === 0 && q.tail.toLowerCase() === r.txid).length
  const oldCounts = old.map(per)
  const secondAsked = old.every((r) => asked.filter((q) => q.kind === 'status' && q.server === 1 && q.tail.toLowerCase() === r.txid).length === per(r))
  check('H61 an unlock with eleven swaps spreads its first questions: four swaps to a round, the newest first, five seconds between rounds, every swap asked once',
    perRound.map((r) => r.length).join() === '4,4,3' && firstRound && onceAll && waits[0] === 5000 && waits[1] === 5000 && waits[2] === 20_000, `${perRound.map((r) => r.length).join()} asked; waits ${waits.join()}`)
  check('H61b ...and after that each keeps its own pace: in the hour after a new swap, the new one is asked about every 30 seconds while a row two to six days old is asked in 3 rounds and one a week old or more in one (a new swap used to set the pace for every old row); each of those rounds asks the old rows of both operators, as the first shows them still under way',
    oldCounts.join() === '3,3,3,3,3,1,1,1,1,1' && secondAsked && per(fresh1) >= 119 && per(fresh1) <= 122, `new: ${per(fresh1)}; old: ${oldCounts.join()}; the second operator asked in the same rounds: ${secondAsked}`)

  // a caller that comes back later than it was asked to
  await fresh()
  const nine = Array.from({ length: 9 }, (_, i) => made(`late ${i}`, { ts: clock - i * 1000 }))
  for (const r of [...nine].reverse()) xlog.recordXSwap(r, sec.storeSession())
  const turns = []
  for (let i = 0; i < 3; i++) {
    const from = asked.length
    await poll()
    turns.push(new Set(statusAsksSince(from).map((q) => q.tail.toLowerCase())))
    clock += 30_000
  }
  const hadTurn = nine.filter((r) => turns.some((t) => t.has(r.txid))).length
  check('H61c the swaps waiting longest go first, so every swap gets its turn from a caller that comes back later than asked (a page that was hidden, a slow timer): nine new swaps and a round every 30 seconds, where the first four are due again each time, and after three rounds all nine have been asked about',
    turns.map((t) => t.size).join() === '4,4,4' && hadTurn === 9, `${turns.map((t) => t.size).join()} asked; ${hadTurn} of 9 had a turn`)

  // what one swap costs, start to end
  const stages = (p, plan) => {
    const row = xlog.findXSwap(p.from, p.built.txid)
    const at = (now) => plan.filter(([minute]) => now - p.at >= minute * MINUTE).pop()?.[1]
    for (const i of [0, 1]) world.over[i].status = () => { const stage = at(clock); return json(stage === undefined ? UNKNOWN : stageOf(row, stage)) }
  }
  await fresh()
  const healthy = await prepare('btc>ltc')
  await xs.sendXSwap(healthy, client(async () => healthy.built.txid), BTC)
  await pause(80)
  stages(healthy, [[12, 'seen'], [20, 'swapping'], [25, 'paying'], [27, 'paid']])
  const svcH = service(false)
  const mark = asked.length
  const story = await follow(healthy.at + DAY, svcH)
  const cost = statusAsksSince(mark)
  check('H62 one healthy Bitcoin swap, from the send to the payout 27 minutes on: 55 status questions, one every 30 seconds, all to the first operator; the second is never asked, the coin\'s data service is never asked, and once it is paid nothing is asked again',
    story.map((r) => r.state).join() === 'seen,swapping,paying,paid' && cost.length === 55 && cost.every((q) => q.server === 0) && svcH.asks.length === 0 && cost[cost.length - 1].at === healthy.at + 27 * MINUTE,
    `${story.map((r) => r.state).join()}; ${cost.length} status questions, ${cost.filter((q) => q.server === 1).length} to the second operator, ${svcH.asks.length} to the data service`)

  // a Dogecoin swap the swap network never reports
  await fresh()
  const dogeShown = await prepare('doge>btc')
  await xs.sendXSwap(dogeShown, client(async () => dogeShown.built.txid), DOGE)
  await pause(80)
  const svcShown = service(true)
  await follow(dogeShown.at + 3 * HOUR, svcShown)
  const firstUnlock = svcShown.asks.map((q) => (q.at - dogeShown.at) / MINUTE).join()
  await pause(80)
  await relock()
  await follow(dogeShown.at + 2 * DAY, svcShown)
  await pause(80)
  await relock()
  await follow(dogeShown.at + 40 * DAY, svcShown)
  const shownRow = xlog.findXSwap('doge', dogeShown.built.txid)
  check('H63 a Dogecoin swap its own network shows and the swap network never reports costs Dogecoin\'s data service ONE question, at half an hour, and none ever again: not in three hours, not after a lock, not in forty days and three unlocks; the row waits as "sent" and is never called not found',
    firstUnlock === '30' && svcShown.asks.length === 1 && svcShown.asks[0].from === 'doge' && shownRow.state === 'sent' && shownRow.shown === true, `asked at minute ${firstUnlock}; ${svcShown.asks.length} in all; row ${shownRow.state}`)
  await fresh()
  const dogeGone = await prepare('doge>btc')
  await xs.sendXSwap(dogeGone, client(async () => dogeGone.built.txid), DOGE)
  await pause(80)
  const svcGone = service(false)
  const goneStory = await follow(dogeGone.at + 3 * HOUR, svcGone)
  await pause(80)
  await relock()
  await follow(dogeGone.at + 2 * DAY, svcGone)
  check('H64 the same when the data service has never seen it: two questions, at 30 and at 40 minutes, then "could not be found"; nothing more is asked of it while the swap servers still say the same, at the next unlock either',
    svcGone.asks.map((q) => (q.at - dogeGone.at) / MINUTE).join() === '30,40' && goneStory.length === 1 && goneStory[0].state === 'lost' && xlog.findXSwap('doge', dogeGone.built.txid).state === 'lost', `asked at minutes ${svcGone.asks.map((q) => (q.at - dogeGone.at) / MINUTE).join()}`)
  const confirmAt = async (age) => {
    await fresh()
    const r = made('confirm', { ts: clock - age })
    xlog.recordXSwap(r, sec.storeSession())
    const t = clock
    const svc = service(false)
    const first = await poll(svc)
    await follow(t + HOUR, svc)
    return `${first.next === null ? 'not again' : first.next / MINUTE} | ${svc.asks.map((q) => (q.at - t) / MINUTE).join()} | ${xlog.findXSwap('btc', r.txid).state}`
  }
  const confirms = { '3 days': await confirmAt(3 * DAY), '10 days': await confirmAt(10 * DAY), '40 days': await confirmAt(40 * DAY) }
  check('H64b the confirming question comes ten minutes after the first "never seen" at any age, though a swap that old is otherwise asked about every half hour, every six hours or once per unlock: the round names ten minutes, the data service is asked at the unlock and ten minutes on, and the swap is then "could not be found"',
    Object.values(confirms).every((v) => v === '10 | 0,10 | lost'), big(confirms))
  // a first "never seen" whose confirming question can't be put: one swap server stops answering before it is due
  await fresh()
  const waiting = rowFor('paid doge>btc')
  xlog.recordXSwap(waiting, sec.storeSession())
  const tw = waiting.ts
  clock = tw + 31 * MINUTE
  const svcWait = service(false)
  const markWait = asked.length
  const roundsAt = []
  for (;;) {
    if (clock >= tw + 35 * MINUTE) world.over[1].status = () => new Response('unavailable', { status: 503 })
    const r = await poll(svcWait)
    roundsAt.push(clock)
    if (r === null || typeof r !== 'object' || r.next === null || clock + r.next > tw + 90 * MINUTE) break
    clock += r.next
  }
  const askedAt = statusAsksSince(markWait).filter((q) => q.server === 0 && q.at >= tw + 35 * MINUTE).map((q) => q.at)
  const secondAt = statusAsksSince(markWait).filter((q) => q.server === 1 && q.at >= tw + 35 * MINUTE).map((q) => q.at)
  const gaps = askedAt.slice(1).map((t, i) => t - askedAt[i])
  const firstHour = askedAt.filter((t) => t < tw + HOUR)
  const wantGaps = [...Array(49).fill(30_000), 5 * MINUTE, ...Array(5).fill(5 * MINUTE)]
  const stillWaiting = xlog.findXSwap('doge', waiting.txid)
  check('H64c a sent Dogecoin swap with its first "never seen" noted at 31 minutes, whose second swap server answers with an error from minute 35, so the confirming question is never put: from minute 35 to the hour it is asked about every 30 seconds (50 times, both servers each time), then every 5 minutes, at the pace of its age; a confirming time already passed does not make it due on every round (it was asked about every 5 seconds); the data service was asked once, and the swap waits as "sent" with its note',
    firstHour.length === 50 && askedAt[0] === tw + 35 * MINUTE && big(gaps) === big(wantGaps) && secondAt.length === askedAt.length && roundsAt.length <= 66 &&
      svcWait.asks.length === 1 && svcWait.asks[0].at === tw + 31 * MINUTE && stillWaiting?.state === 'sent' && stillWaiting.unseenAt === tw + 31 * MINUTE,
    `${firstHour.length} questions from minute 35 to the hour, ${askedAt.length - firstHour.length} after it, gaps ${[...new Set(gaps)].map((g) => g / 1000).join()} s; ${roundsAt.length} rounds; data service asked ${svcWait.asks.length} time(s)`)
  // a source network the wallet hides: the caller refuses before anyone is asked
  await fresh()
  const hiddenSwap = await prepare('doge>btc')
  await xs.sendXSwap(hiddenSwap, client(async () => hiddenSwap.built.txid), DOGE)
  await pause(80)
  let reached = 0
  const hidden = service(new Error('That network is hidden, so it was not asked.'))
  const shownNets = []
  const watcherSeen = (from, txid) => (shownNets.includes(from) ? (reached++, Promise.resolve(false)) : hidden(from, txid))
  await follow(hiddenSwap.at + 2 * DAY, watcherSeen)
  const whileHidden = `${xlog.findXSwap('doge', hiddenSwap.built.txid).state} ${reached}`
  shownNets.push('doge')
  await pause(80)
  await relock()
  await follow(hiddenSwap.at + 2 * DAY + 2 * HOUR, watcherSeen)
  check('H65 a swap from a network the wallet now hides: the caller\'s answer is "not asked", so its data service gets no question at all, and the row waits as "sent" for as long as that lasts; with the network shown again, the next unlock asks it like any other (twice, ten minutes apart, then the row is settled)',
    whileHidden === 'sent 0' && reached === 2 && xlog.findXSwap('doge', hiddenSwap.built.txid).state === 'lost', `${whileHidden} | ${reached} questions once shown`)

  // both swap servers take the question and never answer
  await fresh()
  const stuck = [made('stuck old', { ts: clock - 3 * DAY }), made('stuck new', { ts: clock })]
  for (const r of stuck) xlog.recordXSwap(r, sec.storeSession())
  for (const o of world.over) o.status = neverAnswers
  let atOnce = null
  let hung
  const builtIn = AbortSignal.timeout
  try {
    // the wallet's own timer is the deadline here, so that it can be made short
    AbortSignal.timeout = undefined
    // Nor does it pass before what was asked meanwhile has been counted: a
    // busy machine took over 40 ms for a wait of 20 ms, and the count then
    // held the second server's questions too (2.9.3).
    let letPass
    const held = new Promise((r) => (letPass = r))
    hung = await withQuickDeadlines(async () => {
      const p = poll()
      for (let i = 0; i < 100 && count('status') < 2; i++) await pause(20)
      await pause(20)
      atOnce = asked.filter((q) => q.kind === 'status').map((q) => q.tail.toLowerCase())
      letPass()
      return p
    }, held)
  } finally {
    AbortSignal.timeout = builtIn
  }
  check('H66 when both swap servers take a question and never answer, a round still ends, by the deadline; the swaps are asked about side by side, the newest first, so one that never answers holds up no other',
    quietRound(hung) && atOnce?.join() === [stuck[1].txid, stuck[0].txid].join() && count('status') === 4, `${hung === 'still waiting' ? hung : 'ended'}; asked at once: ${atOnce?.length}`)

  // a slip while one swap is being settled
  await fresh()
  for (const name of ['paid btc>ltc', 'paid ltc>btc']) {
    xlog.recordXSwap(rowFor(name), sec.storeSession())
    world.statuses[S(name).rec.txid] = S(name).answer
  }
  let clockReads = 0
  const slipped = await xs.pollXSwaps({ txSeen: async () => false, now: () => { if (++clockReads === 2) throw new Error('a slip'); return clock } }, sec.storeSession()).then((v) => v, (e) => e)
  const afterSlip = xlog.xswaps().map((r) => r.state).sort().join()
  clock += 30_000
  const made2 = await poll()
  check('H66b a failure while one swap is being settled stops that swap only: the round still ends and the other swap is moved on; the one it happened to moves at its next check',
    Array.isArray(slipped?.changed) && slipped.changed.length === 1 && slipped.changed[0].state === 'paid' && afterSlip === 'paid,sent' && made2.changed?.length === 1 && made2.changed[0].state === 'paid', `${slipped instanceof Error ? slipped.message : afterSlip}`)

  // a list a newer version of the wallet wrote
  await fresh()
  xlog.recordXSwap(made('newer'), sec.storeSession())
  await rewriteList((blob) => ({ ...blob, v: 2 }))
  const mark2 = asked.length
  const unwritable = await poll(service(false))
  check('H67 a list a newer version of the wallet wrote takes no write, so the status check asks nothing about it and names no time to come back', quietRound(unwritable) && unwritable.next === null && asked.length === mark2 && xlog.followedXSwaps().length === 1)
})

await group('H5', async () => {
  // what the form asks before any address is given
  await fresh()
  const q = await xs.xswapQuote('btc', asset('sol'), 400000n, FEE)
  const sent = asked.filter((r) => r.kind === 'quote')
  check('H28 the form\'s quote asks without any address of the user\'s (none is needed to show a price), with the fee, for a swap in one piece, and reads as the one-piece quote recorded for that question (3.10136701 SOL, not the 3.12068199 the network quoted for four pieces)',
    q.expected === 310136701n && q.fees.affiliate === 1560545n && q.asset === 'SOL.SOL' && sent.length === 1 && sent[0].server === 0 && !('destination' in sent[0].params) && !('refund_address' in sent[0].params) && sent[0].params.amount === '400000' &&
      sent[0].params.affiliate === 't' && sent[0].params.affiliate_bps === '50' && poolName(sent[0].params.from_asset) === 'BTC.BTC' && poolName(sent[0].params.to_asset) === 'SOL.SOL' &&
      sent[0].params.streaming_interval === '1' && sent[0].params.streaming_quantity === '1' && JSON.stringify(sent[0].params) === JSON.stringify(F.quotesOnePiece['BTC.BTC>SOL.SOL fee, no destination'].ask), big(sent.map((r) => r.params)))
  await fresh()
  const halted = await rejects(() => xs.xswapQuote('btc', asset('eth'), 400000n, FEE))
  check('H28b a halted coin\'s quote is refused by the first operator and the second is not asked', refused(halted) && count('quote', 0) === 1 && count('quote', 1) === 0, said(halted))
  const fell = []
  for (const [label, how] of [['HTTP 503', () => new Response('unavailable', { status: 503 })], ['HTTP 429', () => new Response('slow down', { status: 429 })], ['no answer', silent]]) {
    await fresh()
    world.over[0].quote = how
    const e = await rejects(() => xs.xswapQuote('btc', asset('sol'), 400000n, FEE))
    if (e !== null || count('quote', 1) !== 1) fell.push(`${label}: ${said(e)}`)
  }
  check('H28c ...while a 503, a 429 or no answer from the first sends the same question to the second', fell.length === 0, fell.join(' | '))

  // what can be offered now
  await fresh()
  const have = {}
  for (const a of cfg.XSWAP_ASSETS) {
    have[a.id] = DEST[a.id]
    have[a.network] = DEST[a.id]
    if (a.kind !== 'utxo') have[a.kind] = DEST[a.id]
  }
  const market = await xs.xswapMarket('doge', have, FEE)
  const by = Object.fromEntries(market.offered.map((o) => [o.id, o.reason]))
  check('H29 from Dogecoin the wallet lists the ten other coins and never Dogecoin itself; as recorded, the four on Ethereum and Base carry a reason they can\'t be had now and the six others carry none',
    market.offered.length === 10 && !('doge' in by) && ['eth', 'eth-usdc', 'base-eth', 'base-usdc'].every((id) => typeof by[id] === 'string' && by[id] !== '' && !JARGON.test(by[id])) &&
      ['btc', 'ltc', 'bnb', 'sol', 'trx', 'tron-usdt'].every((id) => id in by && by[id] === undefined), big(by))
  const off = await xs.xswapMarket('doge', have, { ...FEE, name: '' })
  check('H29c the market answer carries what a refund would cost on the sending chain right now (the first operator\'s figure, so the form can refuse a swap too small to be worth returning), and 0 with swaps switched off',
    typeof market.refundCost === 'bigint' && market.refundCost > 0n && market.refundCost === BigInt(entry(world.inbound[0], 'DOGE').outbound_fee) && off.refundCost === 0n && off.offered.every((o) => typeof o.reason === 'string'),
    `${market.refundCost} | ${off.refundCost}`)
  // the form reads the network's settings as the review does
  const formSays = async (setup) => {
    await fresh()
    setup()
    const m = await xs.xswapMarket('doge', have, FEE).catch((e) => e)
    return m instanceof Error ? m : Object.fromEntries(m.offered.map((o) => [o.id, o.reason]))
  }
  const formDest = await formSays(() => { world.mimir[0].HALTSIGNINGBTC = 1 })
  const reviewDest = await rejects(() => prepare('doge>btc'))
  const formAsked = [count('mimir', 0), count('mimir', 1)].join()
  const formSource = await formSays(() => { world.mimir[0].HALTOUTBOUNDDOGE = 1 })
  const reviewSource = await rejects(() => prepare('doge>btc'))
  const formAll = await formSays(() => { world.mimir[0].HALTSIGNING = 1 })
  const formSecond = await formSays(() => { world.over[0].mimir = silent; world.mimir[1].HALTSIGNINGBTC = 1 })
  const formDecoys = await formSays(() => { for (const m of world.mimir) Object.assign(m, { HALTETHSIGNING: 1, HALTTRRONTRADING: 1, HALTBTCHAIN: 1 }) })
  const formNone = await formSays(() => { for (const o of world.over) o.mimir = silent })
  const shown = (by) => !(by instanceof Error) && ['btc', 'ltc', 'bnb', 'sol', 'trx', 'tron-usdt'].filter((id) => by[id] === undefined).join()
  const allSource = (by) => !(by instanceof Error) && Object.values(by).length === 10 && Object.values(by).every((r) => r === by.btc) && typeof by.btc === 'string' && by.btc !== formDest.btc
  check('H29d the form marks coins by the same settings the review refuses by, so the two agree: with Bitcoin\'s payouts paused, Bitcoin carries the reason a halted coin carries and the review of a swap to it says Bitcoin is paused; with Dogecoin\'s paused, or everything\'s, every coin carries the reason for a paused source and the review says Dogecoin is paused. The form asks one operator (the second when the first is silent), reads no look-alike name, and with no settings from anyone it says the network can\'t be read',
    shown(formDest) === 'ltc,bnb,sol,trx,tron-usdt' && formDest.btc === formDest.eth && typeof formDest.btc === 'string' && !JARGON.test(formDest.btc) && refused(reviewDest, { cls: xs.XSwapUnavailable, re: /paused Bitcoin for now/ }) && formAsked === '2,1' &&
      allSource(formSource) && refused(reviewSource, { cls: xs.XSwapUnavailable, re: /paused Dogecoin for now/ }) && allSource(formAll) && shown(formSecond) === 'ltc,bnb,sol,trx,tron-usdt' && shown(formDecoys) === 'btc,ltc,bnb,sol,trx,tron-usdt' &&
      refused(formNone, { cls: xs.XSwapUnavailable }), `${big(formDest)} | ${said(reviewDest)} | ${formAsked} | ${big(formSource)} | ${said(reviewSource)} | ${shown(formSecond)} | ${shown(formDecoys)} | ${said(formNone)}`)
  await fresh()
  const noTron = { ...have }
  for (const k of ['trx', 'tron-usdt', 'tron']) delete noTron[k]
  for (const l of world.pools) l.find((p) => p.asset === 'SOL.SOL').status = 'Staged'
  const less = Object.fromEntries((await xs.xswapMarket('btc', noTron, FEE)).offered.map((o) => [o.id, o.reason]))
  check('H29b a network the wallet holds no address on, and a coin whose pool is only staged, are not offered either', !('btc' in less) && ['trx', 'tron-usdt', 'sol'].every((id) => typeof less[id] === 'string' && less[id] !== '') && less.ltc === undefined && less.doge === undefined, big(less))
  // what a longer fee name costs on the form (C3d's table): USDT on TRON takes a name of 11 characters at most
  await fresh()
  const byName = async (name) => Object.fromEntries((await xs.xswapMarket('btc', have, { ...FEE, name })).offered.map((o) => [o.id, o.reason]))
  const twelve = await byName('abcdefghijkl')
  const eleven = await byName('abcdefghijk')
  const others = ['ltc', 'doge', 'bnb', 'sol', 'trx']
  check('H29e a coin whose instruction can\'t fit beside the fee name is not offered, with the reason for it: with a name of 12 characters, USDT on TRON carries "This coin can\'t be swapped to from this wallet right now." while Litecoin, Dogecoin, BNB, SOL and TRX carry none; with 11 characters USDT on TRON is offered too (Ethereum and Base are halted as recorded, and carry that reason first)',
    twelve['tron-usdt'] === xs.XSWAP_WHY.noFit && others.every((id) => id in twelve && twelve[id] === undefined) && ['eth', 'eth-usdc', 'base-eth', 'base-usdc'].every((id) => twelve[id] === xs.XSWAP_WHY.paused) &&
      eleven['tron-usdt'] === undefined && others.every((id) => id in eleven && eleven[id] === undefined) && /^This coin can['\u2019]t be swapped to from this wallet right now\.$/.test(xs.XSWAP_WHY.noFit ?? ''),
    `${big(twelve)} | ${big(eleven)}`)
  check('H30 in all of section H nothing was asked of any host but the two operators and the price service, and never with anything but a plain GET',
    unexpected.length === 0 && requests.every((r) => r.method === 'GET' && r.body === undefined && (r.headers === undefined || Object.keys(r.headers).length === 0)), unexpected.slice(0, 3).join(' | '))
})

console.log('--- J. the modules\' own rules ---')
await group('J', async () => {
  const src = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : null)
  const bare = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
  const files = { xswap: src('src/lib/xswap.ts'), xswaplog: src('src/lib/xswaplog.ts'), xswapcfg: src('src/lib/xswapcfg.ts') }
  check('J1 the three new modules exist', Object.values(files).every((s) => s !== null), Object.entries(files).filter(([, s]) => s === null).map(([f]) => f).join())
  check('J2 xswap.ts holds no web address of its own, in code or in a comment: its hosts are the two in xswapcfg.ts, where the CSP check reads them', files.xswap !== null && !/https?:\/\//i.test(files.xswap))
  const CALLS = /\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource/
  const self = readFileSync('scripts/check-xswap.mjs', 'utf8')
  check('J3 of the new files only xswap.ts calls the network: xswapcfg.ts and xswaplog.ts hold no network call at all, and neither they, this check nor its recorded answers hold the call\'s text',
    files.xswap !== null && /\bfetch\(/.test(files.xswap) && [files.xswaplog, files.xswapcfg].every((s) => s !== null && !CALLS.test(s)) && !/fetch\(/.test(self) && !/fetch\(/.test(readFileSync('scripts/fixtures/thorchain-answers.json', 'utf8')))
  // every module a file loads with it; `import type`, and a list of nothing but `type` names, load nothing
  const imports = (s) => [...bare(s).matchAll(/(?:^|\n)\s*(?:import|export)\s+(type\s+)?(?:([\w*${}\s,]+?)\s+from\s+)?['"]([^'"]+)['"]/g)]
    .map((m) => ({ type: m[1] !== undefined || /^\{\s*(?:type\s+[\w$]+(?:\s+as\s+[\w$]+)?\s*,?\s*)+\}$/.test((m[2] ?? '').trim()), from: m[3] }))
  const HEAVY = /^\.\/(?:evm|sol|tron|solswap|solstake|tronstake|txbuild|xswap)(?:\.ts)?$|(?:^|\/)engines\//
  const heavy = ['xswaplog', 'xswapcfg'].flatMap((f) => (files[f] === null ? [`${f}: missing`] : imports(files[f]).filter((i) => !i.type && HEAVY.test(i.from)).map((i) => `${f} imports ${i.from}`)))
  check('J4 xswapcfg.ts and xswaplog.ts import no engine, no transaction builder and no xswap, so the App chunk can read the fee and the record without them', heavy.length === 0, heavy.join(', '))
  const walk = (start) => {
    const seen = new Set()
    const todo = [start]
    while (todo.length > 0) {
      const f = todo.pop()
      if (seen.has(f) || !existsSync(f)) continue
      seen.add(f)
      for (const i of imports(readFileSync(f, 'utf8'))) if (!i.type && i.from.startsWith('./')) todo.push(`src/lib/${i.from.slice(2).replace(/\.ts$/, '')}.ts`)
    }
    return seen
  }
  const ENGINES = ['evm', 'sol', 'tron', 'solswap', 'solstake', 'tronstake'].map((n) => `src/lib/${n}.ts`)
  const reach = { xswapcfg: walk('src/lib/xswapcfg.ts'), xswaplog: walk('src/lib/xswaplog.ts'), xswap: walk('src/lib/xswap.ts') }
  check('J4b ...followed to the end: nothing they load reaches an engine, txbuild.ts or xswap.ts; and xswap.ts itself reaches the builder and no engine',
    [reach.xswapcfg, reach.xswaplog].every((set) => set.size >= 1 && ![...ENGINES, 'src/lib/txbuild.ts', 'src/lib/xswap.ts'].some((f) => set.has(f))) && reach.xswap.has('src/lib/txbuild.ts') && reach.xswap.has('src/lib/xswaplog.ts') &&
      !ENGINES.some((f) => reach.xswap.has(f)), Object.entries(reach).map(([k, v]) => `${k}: ${v.size}`).join(', '))
  const ALLOWED = ['./xswapcfg', './xswaplog', './txbuild', './utxosend', './pending', './securestore', './addrcheck', './utxoaddr', './networks', './prices', './types']
  const stray = files.xswap === null ? ['missing'] : imports(files.xswap).filter((i) => !i.type && !ALLOWED.includes(i.from) && !/^@scure\/(?:btc-signer|base)(?:\/|$)|^@noble\/hashes(?:\/|$)/.test(i.from)).map((i) => i.from)
  check('J5 xswap.ts imports only what its contract names', stray.length === 0, stray.join(', '))
  check('J5b the review\'s check of the signed bytes takes its list of coins from the builder\'s own reading of it (txbuild\'s swapCoins: a coin named twice is one coin, unconfirmed if either copy says so), so the two can\'t disagree about which coins there are',
    files.xswap !== null && bare(files.xswap).includes('const byOutpoint = new Map(swapCoins(a.utxos).map((u) => [`${u.txid}:${u.vout}`, u]))') && !/new Map\(a\.utxos\b/.test(bare(files.xswap)) &&
      /import \{[^}]*\bswapCoins\b[^}]*\} from '\.\/txbuild'/.test(bare(files.xswap)))
  const fee0 = cfg.xswapFee?.()
  const feeSet = (o) => cfg.xswapFeeSet?.({ ...FEE, ...o })
  // An address of the swap network's own chain as its records write one, by this suite's own reading:
  // "thor1", twenty bytes, small letters, a good checksum. A detail says what shape an address of the
  // wallet's record has, never the address (K10).
  const isThorAddress = (v) => {
    if (typeof v !== 'string' || !/^thor1[02-9ac-hj-np-z]{38}$/.test(v)) return false
    try {
      const d = bech32.decode(v)
      return d.prefix === 'thor' && bech32.fromWords(d.words).length === 20
    } catch {
      return false
    }
  }
  // The two addresses of the record as registered (2026-12-16; the same address), held by their sha256 so a
  // change of either is a deliberate edit here too: a digest is not a copy, and the address stays in
  // xswapcfg.ts alone (K10). Its record on the network is checked by checkFeeName and by check:health.
  const PINNED_DIGEST = '47c9d4c8d387e19643348f2ce3489083d30bf9a22f93f849cead160cc477523d'
  const digestOf = (v) => (typeof v === 'string' ? hex.encode(sha256(new TextEncoder().encode(v))) : '')
  const shapeOf = (v) => (isThorAddress(v) ? 'an address of the network\'s own chain' : typeof v !== 'string' ? typeof v : v === '' ? 'empty' : `no such address (${v.length} characters)`)
  check('J6 the fee is 0.5% under the name the owner registered on the swap network on 2026-12-16, "klh" (three characters: every coin fits, C3f), with the owner its record must have and the one address it must pay written down, each an address of the swap network\'s own chain (the same one, as registered), and no payout coin (none in this version), so the feature is on; the wallet\'s fee is put together in ONE place, xswapFee(), from its constants; and the feature is on exactly when the name, the owner its record must have and the address it must pay are all filled in, with the payout coin and its address both filled in or both empty. Changing the name or either address is a deliberate edit to this line, as changing the rate is (the addresses by their digest: never written here)',
    cfg.XSWAP_FEE_BPS === 50 && cfg.XSWAP_NAME === 'klh' && cfg.xswapOn?.() === true &&
      [cfg.XSWAP_NAME_OWNER, cfg.XSWAP_NAME_PAYS].every(isThorAddress) && cfg.XSWAP_NAME_OWNER === cfg.XSWAP_NAME_PAYS && [cfg.XSWAP_NAME_OWNER, cfg.XSWAP_NAME_PAYS].every((a) => digestOf(a) === PINNED_DIGEST) && cfg.XSWAP_NAME_ASSET === '' && cfg.XSWAP_NAME_ASSET_PAYS === '' &&
      JSON.stringify(fee0) === JSON.stringify({ name: cfg.XSWAP_NAME, bps: cfg.XSWAP_FEE_BPS, owner: cfg.XSWAP_NAME_OWNER, pays: cfg.XSWAP_NAME_PAYS, asset: cfg.XSWAP_NAME_ASSET, assetPays: cfg.XSWAP_NAME_ASSET_PAYS }) &&
      files.xswapcfg !== null && /export function xswapOn\(\): boolean \{\s*return xswapFeeSet\(xswapFee\(\)\)\s*\}/.test(bare(files.xswapcfg)) && cfg.xswapOn() === cfg.xswapFeeSet(fee0) &&
      /export function xswapFee\(\): XSwapFee \{\s*return \{\s*name: XSWAP_NAME,\s*bps: XSWAP_FEE_BPS,\s*owner: XSWAP_NAME_OWNER,\s*pays: XSWAP_NAME_PAYS,\s*asset: XSWAP_NAME_ASSET,\s*assetPays: XSWAP_NAME_ASSET_PAYS,?\s*\}\s*\}/.test(bare(files.xswapcfg)) &&
      feeSet({}) === true && feeSet({ name: '' }) === false && feeSet({ owner: '' }) === false && feeSet({ pays: '' }) === false && feeSet({ asset: 'BTC.BTC' }) === false && feeSet({ assetPays: VEC.btc }) === false &&
      feeSet({ asset: 'BTC.BTC', assetPays: VEC.btc }) === true,
    `"${cfg.XSWAP_NAME}" at ${cfg.XSWAP_FEE_BPS} bps | owner: ${shapeOf(cfg.XSWAP_NAME_OWNER)}; paid: ${shapeOf(cfg.XSWAP_NAME_PAYS)}${cfg.XSWAP_NAME_OWNER === cfg.XSWAP_NAME_PAYS ? ', the same' : ', another'}; digest ${digestOf(cfg.XSWAP_NAME_OWNER) === PINNED_DIGEST ? 'as registered' : 'NOT as registered'} | payout coin "${cfg.XSWAP_NAME_ASSET}", its address ${shapeOf(cfg.XSWAP_NAME_ASSET_PAYS)}`)
  // Nothing asked: with no answers at all, the wallet's own fee ends in "couldn't reach", never in "not
  // switched on". Then the record as the two addresses say it, from both servers at the recorded height and
  // good past the margin, and the same with a made-up stranger as owner from one server.
  const feeTaken = thrown(() => xs.checkFeeName([null, null], [null, null], fee0))
  const top = F.lastblock[0].thorchain
  const pinRecord = { name: cfg.XSWAP_NAME, owner: cfg.XSWAP_NAME_OWNER, aliases: [{ chain: 'THOR', address: cfg.XSWAP_NAME_PAYS }], preferred_asset: '.', expire_block_height: top + cfg.XSWAP_NAME_MARGIN_BLOCKS + 1 }
  const pinOk = thrown(() => xs.checkFeeName([copy(pinRecord), copy(pinRecord)], [top, top], fee0))
  const nobody = thorpub('thor', bytes('a stranger who owns no fee name', 20))
  const pinOther = thrown(() => xs.checkFeeName([copy(pinRecord), { ...copy(pinRecord), owner: nobody }], [top, top], fee0))
  check('J6b the wallet\'s own fee is one the swap module accepts (an owner and a paid address with good checksums, a name an instruction can carry): asked about with no answers at all, its record ends in "couldn\'t reach", never "not switched on" (a pin filled in but malformed would show the Swap button and list every coin as switched off); a record from both servers saying exactly what the pins say passes the wallet\'s check, and the same record with a stranger as owner, from one server, puts swaps on hold',
    cfg.xswapOn?.() === true && refused(feeTaken, { cls: xs.XSwapUnavailable, re: /^Couldn['\u2019]t reach the swap network right now\./ }) && pinOk === null &&
      refused(pinOther, { cls: xs.XSwapUnavailable, re: /^Swaps are on hold/ }) && isThorAddress(nobody) && nobody !== cfg.XSWAP_NAME_OWNER,
    `${said(feeTaken)} | ${said(pinOk)} | ${said(pinOther)}`)
  check('J7 the limits are the ones disclosed: $500 a swap, 1% under the quote, costs and a refund\'s cost at most 5%, a minimum worth 90%, a quote worth at most 105%, a warning at 3%, a review good for a minute, a week of lease on the name',
    cfg.XSWAP_CAP_USD === 500 && cfg.XSWAP_SLIPPAGE_BPS === 100 && cfg.XSWAP_MAX_COST_BPS === 500 && cfg.XSWAP_REFUND_COST_BPS === 500 && cfg.XSWAP_PRICE_FLOOR_BPS === 9000 && cfg.XSWAP_PRICE_CEILING_BPS === 10_500 &&
      cfg.XSWAP_WARN_GAP_BPS === 300 && cfg.XSWAP_REVIEW_MAX_AGE_MS === 60_000 && cfg.XSWAP_NAME_MARGIN_BLOCKS === 100_800)
  check('J7b ...and two the wallet holds for itself: a review reaches the screen with at least 30 s of its minute left, and no swap is under the network\'s dust limit (0.00001 BTC, 0.001 LTC, 1 DOGE: three figures and no more)',
    cfg.XSWAP_REVIEW_MIN_LEFT_MS === 30_000 && cfg.XSWAP_REVIEW_MIN_LEFT_MS < cfg.XSWAP_REVIEW_MAX_AGE_MS && big(cfg.XSWAP_NETWORK_DUST) === '{"btc":"1000n","ltc":"100000n","doge":"100000000n"}', big(cfg.XSWAP_NETWORK_DUST))
  check('J8 two servers, of two operators, Liquify first and Keplr second',
    cfg.XSWAP_SERVERS.length === 2 && cfg.XSWAP_SERVERS[0].base === 'https://gateway.liquify.com/chain/thorchain_api' && cfg.XSWAP_SERVERS[1].base === 'https://lcd-thorchain.keplr.app' &&
      /liquify/i.test(cfg.XSWAP_SERVERS[0].name) && /keplr/i.test(cfg.XSWAP_SERVERS[1].name), big(cfg.XSWAP_SERVERS))
  const TABLE = [['btc', 'btc', 'utxo', 'BTC.BTC', 'b'], ['ltc', 'ltc', 'utxo', 'LTC.LTC', 'l'], ['doge', 'doge', 'utxo', 'DOGE.DOGE', 'd'], ['eth', 'ethereum', 'evm', 'ETH.ETH', 'e'],
    ['eth-usdc', 'ethereum', 'evm', 'ETH.USDC-0XA0B86991C6218B36C1D19D4A2E9EB0CE3606EB48', undefined], ['base-eth', 'base', 'evm', 'BASE.ETH', 'f'], ['base-usdc', 'base', 'evm', 'BASE.USDC-0X833589FCD6EDB6E08F4C7C32D4F71B54BDA02913', undefined],
    ['bnb', 'bnb', 'evm', 'BSC.BNB', 's'], ['sol', 'sol', 'sol', 'SOL.SOL', 'o'], ['trx', 'tron', 'tron', 'TRON.TRX', 'tr'], ['tron-usdt', 'tron', 'tron', 'TRON.USDT-TR7NHQJEKQXGTCI8Q8ZY4PL8OTSZGJLJ6T', undefined]]
  const offTable = TABLE.filter(([id, network, kind, pool, short]) => {
    const a = cfg.xswapAsset(id)
    return a === undefined || a.network !== network || a.kind !== kind || a.pool !== pool || a.chain !== pool.split('.')[0] || a.short !== short || typeof a.priceSymbol !== 'string' || a.priceSymbol === '' || typeof a.symbol !== 'string' || typeof a.name !== 'string'
  }).map(([id]) => id)
  check('J9 the eleven coins, each with its network, kind of address, pool and short code, and nothing else; every pool is in the recorded list, and every address this suite uses is one for its coin',
    offTable.length === 0 && cfg.XSWAP_ASSETS.length === 11 && cfg.xswapAsset('xrp') === undefined && TABLE.every(([id, network, kind, pool]) => F.pools.some((p) => p.asset === pool) && isAddressOn(kind, network, DEST[id])), offTable.join())
  // The step a coin is paid in: the network cuts a payout DOWN to the decimals its pool list gives the
  // coin, when that is 1 to 7 of them. In its 1e8 units that is a multiple of 10^(8 - decimals).
  const stepFor = (pool) => { const d = F.pools.find((p) => p.asset === pool)?.decimals; return Number.isInteger(d) && d >= 1 && d <= 7 ? 10n ** BigInt(8 - d) : 1n }
  const offStep = cfg.XSWAP_ASSETS.filter((a) => typeof a.step !== 'bigint' || a.step !== stepFor(a.pool)).map((a) => `${a.id}: ${a.step}, the recorded list says ${stepFor(a.pool)}`)
  const millionths = cfg.XSWAP_ASSETS.filter((a) => a.step === 100n).map((a) => a.id).sort().join()
  check('J9b each coin\'s payout step is the one the recorded pool list gives: 100 units (a millionth of a coin) for the four coins it lists with 6 decimals, dollars on Ethereum, Base and TRON and TRX itself, and 1 for the seven it lists with none, or with 9 (SOL)',
    offStep.length === 0 && millionths === 'base-usdc,eth-usdc,tron-usdt,trx' && F.pools.find((p) => p.asset === 'SOL.SOL').decimals === 9 && !('decimals' in F.pools.find((p) => p.asset === 'BTC.BTC')) &&
      F.pools.filter((p) => 'decimals' in p).length === 13, offStep.join(' | '))
  check('J10 a swap starts from Bitcoin, Dogecoin or Litecoin and from nothing else',
    ['btc', 'doge', 'ltc'].every((f) => cfg.isXSwapFrom(f) && cfg.xswapSource(f).id === f && cfg.xswapSource(f).kind === 'utxo') && ['btc-testnet', 'eth', 'sol', 'tron', '', 'BTC'].every((f) => !cfg.isXSwapFrom(f)))
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
  check('J11 this check runs in the offline suite CI runs', /\bxswap\b/.test(pkg.scripts['check:offline']))
  const hidden = ['scripts/check-xswap.mjs', 'scripts/fixtures/thorchain-answers.json'].filter((f) => /[\p{Cf}\p{Co}\p{Zl}\p{Zp}\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/u.test(readFileSync(f, 'utf8')))
  check('J12 this check and its recorded answers hold no invisible or direction-changing character: the ones tested are written as escapes', hidden.length === 0, hidden.join())
  const made = JSON.stringify(F.statuses)
  const shapes = Object.values(F.statuses).filter((s) => s.rec !== null && s.inbound !== 'THOR' && ['BTC', 'LTC', 'DOGE'].includes(s.inbound))
  check('J13 the recorded swaps carry made-up addresses of valid shape (each record\'s refund address is one for its coin, each receiving address one for the coin wanted), and the test wallet\'s own addresses appear in none of them',
    shapes.length === 9 && shapes.every((s) => isAddressOn('utxo', s.rec.from, s.rec.refundAddress) && isAddressOn(asset(s.rec.to).kind, asset(s.rec.to).network, s.rec.toAddress) && /^[0-9a-f]{64}$/.test(s.rec.txid)) &&
      !Object.values(VEC).some((a) => made.includes(a)), shapes.filter((s) => !isAddressOn('utxo', s.rec.from, s.rec.refundAddress)).map((s) => s.rec.refundAddress).join())
})

console.log('--- K. the screens: what loads when, and what they are handed ---')
// The screens are React components, read here as text: what each imports,
// what the dashboard hands the swap screen, and the lines a rule hangs on.
// K8 is the exception: it runs the status watcher itself. A detail printed
// by a failing case names files and never quotes them.
const { readdirSync } = await import('node:fs')
const fileText = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : '')
// what runs: block comments and whole-line comments left out
const fileCode = (f) => fileText(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const listSrc = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? listSrc(`${dir}/${e.name}`) : /\.tsx?$/.test(e.name) ? [`${dir}/${e.name}`] : []))
const resolveImport = (file, spec) => {
  const parts = []
  for (const part of `${file.slice(0, file.lastIndexOf('/'))}/${spec}`.split('/')) { if (part === '..') parts.pop(); else if (part !== '.') parts.push(part) }
  const base = parts.join('/')
  return [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`, base].find((c) => /\.tsx?$/.test(c) && existsSync(c))
}
// Every module a file loads WITH it: value imports and re-exports. `import
// type` loads nothing and neither does a lazy import(); `import { type … }`
// counts as loading, which is why the screens never write a type that way.
const staticImportsOf = (file) => [...fileCode(file).matchAll(/(?:^|\n)\s*(?:import|export)\s+(type\s+)?(?:[\w*${}\s,]+?\s+from\s+)?['"](\.[^'"]+)['"]/g)]
  .filter((m) => m[1] === undefined).map((m) => resolveImport(file, m[2])).filter((f) => f !== undefined)
const closureOf = (roots) => {
  const seen = new Set()
  const todo = [...roots]
  while (todo.length > 0) {
    const f = todo.pop()
    if (seen.has(f)) continue
    seen.add(f)
    todo.push(...staticImportsOf(f))
  }
  return seen
}
const count1 = (s, re) => (s.match(re) ?? []).length
const UI = { modal: 'src/components/XSwapModal.tsx', watch: 'src/components/XSwapWatch.tsx', status: 'src/components/XSwapStatus.tsx', hooks: 'src/components/useXSwaps.ts', words: 'src/components/xswapwords.ts', dash: 'src/components/Dashboard.tsx', card: 'src/components/ChainCard.tsx', row: 'src/components/TxRow.tsx', detail: 'src/components/TxDetailModal.tsx', bump: 'src/components/BumpModal.tsx', send: 'src/components/SendModal.tsx' }
await group('K', async () => {
  const XSWAP = 'src/lib/xswap.ts'
  const BUILDER = 'src/lib/txbuild.ts'
  const ENGINES = ['evm', 'sol', 'tron', 'solswap', 'solstake', 'tronstake'].map((n) => `src/lib/${n}.ts`)
  const early = closureOf(['src/main.tsx', 'src/Shell.tsx', 'src/App.tsx'])
  const light = ['src/lib/xswapcfg.ts', 'src/lib/xswaplog.ts', UI.hooks, UI.words, UI.watch, UI.dash, UI.card, UI.row]
  check(`K1 what the shell and the unlocked wallet load at once (${early.size} modules, walked from main, Shell and App) holds neither the module that calls the swap network, nor the swap screen, nor the transaction builder; the Swap button, the row names, the records and the status watcher are in it, from the light modules`,
    early.size > 40 && ![XSWAP, UI.modal, BUILDER].some((f) => early.has(f)) && light.every((f) => early.has(f)),
    [...[XSWAP, UI.modal, BUILDER].filter((f) => early.has(f)).map((f) => `loaded at once: ${f}`), ...light.filter((f) => !early.has(f)).map((f) => `not loaded: ${f}`)].join(', '))
  const screen = closureOf([UI.modal])
  const withEngine = [...screen].filter((f) => ENGINES.includes(f) || f.startsWith('src/engines/') || /^src\/components\/(?:Evm|Sol|Tron)/.test(f))
  check('K2 the swap screen loads that module and the builder with it, and no engine: nothing of the 0x, Solana or TRON stacks comes with a swap (the walker is no dummy: from the SOL/USDC swap screen it does find the Solana engine)',
    screen.has(XSWAP) && screen.has(BUILDER) && screen.has('src/lib/xswaplog.ts') && screen.has('src/lib/utxosend.ts') && withEngine.length === 0 && closureOf(['src/components/SolSwapModal.tsx']).has('src/lib/solswap.ts'), withEngine.join(', '))
  const all = listSrc('src')
  const valueImporters = all.filter((f) => f !== XSWAP && staticImportsOf(f).includes(XSWAP))
  const lazyImporters = all.filter((f) => /\bimport\(\s*['"][^'"]*\/xswap['"]\s*\)/.test(fileCode(f)))
  const screenImporters = all.filter((f) => staticImportsOf(f).includes(UI.modal))
  check('K3 one file value-imports the module that calls the swap network, the swap screen; one more reaches it, lazily and only while a swap is still followed, the status watcher; and nothing imports the swap screen itself except through lazy()',
    all.length > 80 && valueImporters.join() === UI.modal && lazyImporters.join() === UI.watch && /const \{ pollXSwaps \} = await import\('\.\.\/lib\/xswap'\)/.test(fileCode(UI.watch)) && screenImporters.length === 0,
    `value: ${valueImporters.join()} | lazy: ${lazyImporters.join()} | the screen: ${screenImporters.join()}`)
  const NETWORK_CALL = /\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource/
  const callers = [UI.modal, UI.watch, UI.status, UI.hooks, UI.words].filter((f) => fileText(f) === '' || NETWORK_CALL.test(fileText(f)))
  check('K3b none of the swap\'s screens and helpers calls the network itself, or holds the call\'s text: what is asked goes through the one module', callers.length === 0, callers.join(', '))

  const dash = fileCode(UI.dash)
  const block = /\{active\?\.kind === 'xswap' && xswapOn\(\) && mode === 'real' && activeSlot !== undefined && activeSlot\.hw === null && activeSlot\.chain\.mainnet && \(\s*<ChunkBoundary fallback=\{<ModalFailed onClose=\{closeModal\} \/>\}>\s*<Suspense fallback=\{<ModalPending onClose=\{closeModal\} \/>\}>\s*<XSwapModal\s[^<]*?\/>\s*<\/Suspense>\s*<\/ChunkBoundary>\s*\)\}/.exec(dash)
  const shared = dash.indexOf('<ChunkBoundary key={active?.kind ?? \'none\'}')
  const sharedEnd = dash.indexOf('</ChunkBoundary>', shared)
  check('K4 the dashboard reaches the swap screen through lazy() alone and mounts it in a boundary of its OWN, after the one the other screens share: a chunk that fails to load ends in a message with a way out, and never reaches the shell\'s boundary, which zeroes the keys. It is mounted only with swaps on, in real mode, for a seed account on a real network, with that seed account and the wallet\'s own addresses',
    count1(dash, /const XSwapModal = lazy\(\(\) => import\('\.\/XSwapModal'\)\)/g) === 1 && block !== null && count1(dash, /<XSwapModal\b/g) === 1 && shared > 0 && sharedEnd > shared && block.index > sharedEnd &&
      /account=\{accounts\[activeSlot\.chain\.id\]\}/.test(block[0]) && /ownAddresses=\{ownAddresses\(\)\}/.test(block[0]) && /accountState=\{activeAccountState\}/.test(block[0]) && /onClose=\{closeModal\}/.test(block[0]))
  const app = fileCode('src/App.tsx')
  // the dashboard as App mounts it: from its tag to the line that closes it
  const dashElement = /<Dashboard\b[\s\S]*?\n\s*\/>/.exec(app)?.[0] ?? ''
  const modalCode = fileCode(UI.modal)
  check('K4b beside its own addresses, the swap screen is handed the networks Settings shows, whether or not their engine has loaded (App asks netprefs, which names them without an engine), and where each engine\'s chunk stands (loaded, still loading, or failed until the page is reloaded), as plain values: the dashboard takes the two types from the swap screen as a type import, imports no engine, and makes up no address; the screen tells a network the user hid from one it hasn\'t loaded by those two alone, through leftOut',
    block !== null && /shownNetworks=\{shownNetworks\}/.test(block[0]) && /engines=\{xswapEngines\}/.test(block[0]) && count1(dash, /\bshownNetworks\b/g) === 5 && /\n\s*shownNetworks: readonly string\[\]\n/.test(dash) &&
      /for \(const id of ids\) if \(shownNetworks\.includes\(id\)\) notCounted\.add\(id\)/.test(dash) &&
      /const xswapEngines: XSwapEngines = \{ evm: chunkLoad\(evm\), sol: chunkLoad\(sol\), tron: chunkLoad\(tron\) \}/.test(dash) && count1(dash, /\bxswapEngines\b/g) === 2 &&
      /function chunkLoad\(engine: Engine<unknown>\): EngineLoad \{\s*return engine\.lib !== null \? 'loaded' : engine\.failed \? 'failed' : 'loading'\s*\}/.test(dash) && count1(dash, /\bchunkLoad\(/g) === 4 &&
      /import type \{ EngineLoad, XSwapEngines \} from '\.\/XSwapModal'/.test(dash) && count1(dash, /from '\.\/XSwapModal'/g) === 1 &&
      count1(dashElement, /\bshownNetworks=/g) === 1 && /\n\s*shownNetworks=\{shownNetworks\}\n/.test(dashElement) &&
      count1(app, /\bconst shownNetworks = networksForMode\(mode\)\.filter\(\(id\) => isNetworkShown\(netPrefs, id\)\)/g) === 1 && count1(app, /<Dashboard\b/g) === 1 &&
      /export type EngineLoad = 'loaded' \| 'loading' \| 'failed'/.test(modalCode) && /export type XSwapEngines = Readonly<Record<ChunkEngine, EngineLoad>>/.test(modalCode) &&
      /const shownKey = shownNetworks\.join\('\|'\)\s*const \{ evm: evmLoad, sol: solLoad, tron: tronLoad \} = engines/.test(modalCode) &&
      /leftOut\(market\.market, shownKey\.split\('\|'\), \{ evm: evmLoad, sol: solLoad, tron: tronLoad \}, ownRef\.current\)/.test(modalCode) && count1(modalCode, /\bleftOut\(/g) === 2 &&
      /\[market, haveKey, shownKey, evmLoad, solLoad, tronLoad\]/.test(modalCode) &&
      /if \(!shown\.includes\(network\)\) return 'hidden'\s*const engine = \(Object\.keys\(ENGINE_NETWORKS\) as ChunkEngine\[\]\)\.find\(\(e\) => ENGINE_NETWORKS\[e\]\.real\.includes\(network\)\)\s*if \(engine !== undefined && engines\[engine\] === 'failed'\) return 'failed'\s*return own\[network\] === undefined \? 'loading' : 'asking'/.test(modalCode),
    `${block === null ? 'no swap screen block' : ''} | shownNetworks ${count1(dash, /\bshownNetworks\b/g)} in the dashboard, ${count1(dashElement, /\bshownNetworks=/g)} on it in App | chunkLoad ${count1(dash, /\bchunkLoad\(/g)} | leftOut ${count1(modalCode, /\bleftOut\(/g)}`)
  const card = fileCode(UI.card)
  const button = /\{onSwap !== undefined && \(\s*<button type="button" className="btn btn-secondary" onClick=\{onSwap\}>\s*<IconSwap size=\{17\} \/>\s*Swap\s*<\/button>\s*\)\}/.exec(card)
  const places = [card.indexOf('onClick={onReceive}'), button?.index ?? -1, card.indexOf('onClick={onSend}')]
  check('K5 a card shows Swap, between Receive and Send, exactly when it is handed onSwap; and the dashboard hands it in one place only: swaps switched on, real mode, a seed account (no Ledger), a real network, and Bitcoin, Dogecoin or Litecoin',
    button !== null && /\bonSwap\?: \(\) => void/.test(card) && count1(card, /\bonSwap\b/g) === 4 && places[0] > 0 && places[0] < places[1] && places[1] < places[2] &&
      dash.includes('{...(xswapOn() && mode === \'real\' && s.hw === null && s.chain.mainnet && isXSwapFrom(s.chain.id) && { onSwap: () => setActive({ kind: \'xswap\', slot: s.key }) })}') &&
      count1(dash, /\bonSwap: /g) === 1 && count1(dash, /setActive\(\{ kind: 'xswap'/g) === 1 && count1(dash, /kind: 'xswap'/g) === 2 && /import \{[^}]*\bxswapOn\b[^}]*\} from '\.\.\/lib\/xswapcfg'/.test(dash),
    `${places.join()} | ${count1(card, /\bonSwap\b/g)} | ${count1(dash, /kind: 'xswap'/g)}`)

  const modal = fileCode(UI.modal)
  check('K6 the swap screen takes Kailah\'s fee from xswapFee(), the one place the wallet\'s constants are put together, and from nowhere else (it builds no fee of its own and reads none of the name\'s constants): for the list of coins, for every quote, for the form\'s own check of a quote, and for prepare, which gets a fresh scan\'s coins, the wallet\'s own address and the unlock it began under. The form\'s quote and its check of it are handed the wallet\'s own prices too, so a refusal that would ask for more than the cap allows says the coin can\'t be swapped instead',
    count1(modal, /prepareXSwap\(/g) === 1 &&
      /prepareXSwap\(\{\s*chain,\s*to: target,\s*toAddress,\s*amount,\s*utxos: state\.utxos,\s*keyFor: \(u\) => account\.address\(u\.branch, u\.index\),\s*ownFeeRate,\s*fee: xswapFee\(\),\s*session,\s*gate,\s*\}\)/.test(modal) &&
      /const FEE: XSwapFee = xswapFee\(\)/.test(modal) && count1(modal, /\bxswapFee\(\)/g) === 2 && /xswapMarket\(from, ownRef\.current, FEE\)/.test(modal) && count1(modal, /xswapMarket\(/g) === 1 && /xswapQuote\(from, target, amount, FEE, prices\)/.test(modal) && count1(modal, /xswapQuote\(/g) === 1 &&
      /checkQuote\(\{\s*from,\s*amount: quote\.amount,\s*quote: quote\.view,\s*fee: FEE,\s*outboundFee: refundCost,\s*now: Date\.now\(\),\s*prices,\s*\}\)/.test(modal) && count1(modal, /checkQuote\(/g) === 1 && !/\bname:\s*['"`]/.test(modal) && !/\bbps:\s*\d/.test(modal) && !/\bXSWAP_NAME/.test(modal) && !/\b(?:owner|pays|assetPays)\s*:/.test(modal) &&
      /import \{[^}]*\bxswapFee\b[^}]*\} from '\.\.\/lib\/xswapcfg'/.test(modal) && /const session = storeSession\(\)/.test(modal) && /return scanAccount\(account, client\)/.test(modal))
  {
    // the in-flight ledger's gate (pending.ts LedgerGate, 2026-12-11): taken before the form's in-flight check and
    // scan, handed to prepare, and carried by every record a try makes; every later try is held to otherTryLately
    // (merge review, 2026-12-11), and its write comes before a lost row is reopened
    const core = fileCode('src/lib/xswap.ts')
    const at = (s, x) => s.indexOf(x)
    const later = core.slice(at(core, 'let seen: boolean | null | undefined'))
    check('K6c the swap screen takes the ledger\'s gate for the seed account BEFORE its in-flight check and scan, and hands it to prepare; in sendXSwap every try is held to otherTryLately and every record is made under that gate (a first try\'s broadcast, a later try\'s flagged entry, before a lost row is reopened, and its broadcast), so the swap\'s own records keep the gate in step; and every refusal the ledger makes with nothing sent (another try, a lock, a record storage didn\'t keep, any other) is put in the swap\'s own words on every path, the first try\'s taking its row back',
      at(modal, "ledgerGate('utxo', chain.id, 'seed')") > 0 && at(modal, "ledgerGate('utxo', chain.id, 'seed')") < at(modal, 'utxoInFlightBlock(') &&
        at(modal, 'utxoInFlightBlock(') < at(modal, 'return scanAccount(account, client)') && /if \(!aliveRef\.current \|\| gate === null\) return/.test(modal) &&
        count1(core, /gate: p\.gate/g) === 3 && count1(core, /broadcastUtxo\(client, chain, p\.built, \{ account: 'seed', swap: true, gate: p\.gate \}\)/g) === 2 && count1(core, /broadcastUtxo\(/g) === 2 &&
        /\{ gate: p\.gate \},\s*\)/.test(later) && !/\bholding\b|\bheld \?/.test(later) &&
        at(later, 'const others = await otherTryLately(p, chain.id, txid)') > 0 && at(later, 'const others = await otherTryLately(p, chain.id, txid)') < at(later, 'await recordPending(') &&
        at(later, 'await recordPending(') < at(later, 'await reopenXSwap(p.from, txid, p.session)') &&
        // the ledger's refusals (pending.ts NotSent, LOCKED_BEFORE_SEND) go through ledgerRefusal on every path: the
        // first try takes its row back and may say nothing was sent, a later try speaks of itself (merge of main's
        // RecordNotStored, 2026-12-11)
        count1(later, /throw ledgerRefusal\(e, true\) \?\? e/g) === 2 && count1(core, /ledgerRefusal\(e, false\)/g) === 1 &&
        /const refusal = ledgerRefusal\(e, false\)\s*if \(refusal !== undefined\) \{\s*await dropXSwap\(p\.from, txid, p\.session\)\s*throw refusal\s*\}/.test(core) &&
        count1(core, /\bledgerRefusal\(/g) === 4 && count1(core, /e\.message === LOCKED_BEFORE_SEND/g) === 1 && count1(core, /instanceof (?:AnotherTryRecorded|RecordNotStored|NotSent)\b/g) === 3 &&
        /if \(e instanceof Error && e\.message === LOCKED_BEFORE_SEND\) return new XSwapRefused\(LOCKED\)\s*if \(e instanceof AnotherTryRecorded\) return new XSwapRefused\(later \? PAID_MEANWHILE_LOST : PAID_MEANWHILE\)\s*if \(e instanceof RecordNotStored\) return new XSwapUnavailable\(later \? LEDGER_NOT_STORED_AGAIN : LEDGER_NOT_STORED\)\s*if \(e instanceof NotSent\) return new XSwapRefused\(later \? LEDGER_STOPPED_AGAIN : LEDGER_STOPPED\)\s*return undefined/.test(core))
  }
  {
    // The fee name's record before the scan (audit 2026-12-16, core-2): the scan walks every address of the
    // account through the coin's data service (Dogecoin's allows about a hundred requests an hour), and a
    // record on hold was found only by prepare, after it, on every Continue.
    const at = (x) => modal.indexOf(x)
    const order = ["ledgerGate('utxo', chain.id, 'seed')", 'utxoInFlightBlock(', 'return xswapNameCheck(FEE)', 'return scanAccount(account, client)', 'const prepared = await prepareXSwap(']
    check('K6d the swap screen reads the fee name\'s record (xswapNameCheck, as prepare reads it, with the fee its form uses) after its in-flight check and BEFORE its fresh scan, in a step of its own: a record on hold stops a swap before the scan spends the coin\'s data service, and pressing Continue again costs no scan. In order: the ledger\'s gate, the in-flight check, the name, the scan, prepare (which reads the record again for itself)',
      count1(modal, /\bxswapNameCheck\(/g) === 1 && /return xswapNameCheck\(FEE\)\s*\}\)\s*\.then\(\(\) => \{\s*return scanAccount\(account, client\)\s*\}\)/.test(modal) &&
        order.every((x, i) => at(x) > 0 && (i === 0 || at(order[i - 1]) < at(x))) && /import \{[^}]*\bxswapNameCheck\b[^}]*\} from '\.\.\/lib\/xswap'/.test(modal),
      order.map((x) => `${x}: ${at(x)}`).join(', '))
  }
  const inputs = modal.match(/<input\b[\s\S]*?\/>/g) ?? []
  const kinds = { tick: inputs.filter((i) => /type="checkbox"/.test(i)).length, amount: inputs.filter((i) => /type="text"/.test(i) && /inputMode="decimal"/.test(i) && /value=\{amountStr\}/.test(i)).length }
  check('K6b there is no address to type, scan, pick or save on the swap screen: its only fields are the amount, the list of coins and the tick under the rate warning; it holds no contact component and no address check of its own; and the address a swap pays is read in one place, from the wallet\'s own addresses the dashboard handed in',
    inputs.length === 2 && kinds.tick === 1 && kinds.amount === 1 && count1(modal, /<select\b/g) === 1 && /<select className="input select" value=\{to\?\.id \?\? ''\}/.test(modal) && !/<textarea\b/.test(modal) &&
      !/SaveContact|ContactPicker|ContactName|addContact|useContact|QrScanner|parsePayment|isValidAddress|isAddressOn|RecipientNote|LookalikeWarning|useLookalike/.test(modal) &&
      count1(modal, /\btoAddress = /g) === 1 && /const toAddress = ownRef\.current\[target\.network\]\n\s*if \(toAddress === undefined\) \{\s*setStep\(\{ kind: 'prepare-error', message: XSWAP_WHY\.notShown \}\)\s*return\s*\}/.test(modal) && /const ownRef = useRef\(ownAddresses\)\s*ownRef\.current = ownAddresses/.test(modal),
    `${inputs.length} input(s), ${kinds.tick} tick, ${kinds.amount} amount, ${count1(modal, /<select\b/g)} list`)
  const failedPart = modal.slice(modal.indexOf('{step.kind === \'failed\' && ('), modal.indexOf('{step.kind === \'progress\' && ('))
  const progressPart = modal.slice(modal.indexOf('{step.kind === \'progress\' && ('))
  check('K7 the swap is sent from one line. Retry, offered only after a broadcast with no clear answer, hands that line the SAME prepared swap, so the same bytes; a refusal the network gave outright ("nothing was sent") and a stop by the wallet itself (a review too old to send again among them) offer "Review again" instead, which goes back for a fresh quote; nothing on the failed step prepares a new swap, the step says "not sent" of nothing by itself (only the module that stopped knows), and once a send has resolved it is never called again',
    count1(modal, /sendXSwap\(/g) === 1 && /sendXSwap\(prepared, client, chain\)\s*\.then\(\(txid\) => \{\s*onSent\(\)/.test(modal) && count1(modal, /\bhandleSend\(/g) === 2 && /handleSend\(prepared, false\)/.test(modal) &&
      /\{step\.retry \? \(\s*<button type="button" className="btn btn-primary" onClick=\{\(\) => handleSend\(step\.prepared, true\)\}>\s*Retry\s*<\/button>\s*\) : \(\s*<button type="button" className="btn btn-primary" onClick=\{backForFreshQuote\}>\s*<IconBack size=\{16\} \/>\s*Review again\s*<\/button>\s*\)\}/.test(failedPart) &&
      count1(failedPart, /\bRetry\s*<\/button>/g) === 1 && /: step\.earlier\s*\? 'Couldn’t send it again'\s*: 'Couldn’t send this swap'\}/.test(failedPart) && !/not sent|Nothing was sent|nothing left/i.test(failedPart) &&
      !/prepareXSwap|startPrepare|handleConfirm|handleContinue/.test(failedPart) && !/handleSend|sendXSwap|prepareXSwap|startPrepare/.test(progressPart) &&
      /const broadcast = e instanceof UtxoBroadcastError/.test(modal) && /definite: broadcast && e\.definite,\s*retry: broadcast && !e\.definite,\s*earlier: again,/.test(modal) && /\{step\.definite\s*\? 'The network refused it'\s*: step\.retry\s*\? 'Broadcast failed'/.test(failedPart))
  const margin = Number((/const REVIEW_MARGIN_MS = ([\d_]+)\n/.exec(modal)?.[1] ?? '').replace(/_/g, ''))
  // The review's time. How long is left is worked out in ONE function, from
  // the prepared swap's own deadline less the margin, and nothing by the
  // module's age rule (a clock set back since reads as too old there). The
  // countdown, Confirm's own look at the clock and the disabled button all
  // go by it, and the screen holds no figure of its own for a review's life.
  const leftFn = /export function reviewLeftMs\(prepared: Pick<PreparedXSwap, 'at' \| 'goodUntil'>, now: number\): number \{\s*if \(!\(xswapReviewAge\(prepared, now\) <= XSWAP_REVIEW_MAX_AGE_MS\)\) return 0\s*return Math\.max\(0, prepared\.goodUntil - REVIEW_MARGIN_MS - now\)\s*\}/.test(modal)
  const countdown = modal.slice(modal.indexOf('export function ReviewCountdown('), modal.indexOf('export default function XSwapModal('))
  check('K7b Confirm on a review that has run out sends nothing: it goes back to the form with a note and a fresh quote. The time a review has left is the module\'s own deadline (goodUntil) less a margin, so a press is never raced by the module\'s refusal, and nothing once the module\'s age rule says too old (a clock set back). The review counts that time down in a component of its own, which reads the clock each second and tells the review once, at zero; Confirm is then disabled, and Back from it goes where a late Confirm goes (the form, the note, a fresh quote). The screen keeps no other clock (its other timers are the form\'s quote refresh and its debounce), so nothing re-renders the whole review each second. Confirm also waits for the tick when the rate warning shows, the tick belongs to that one prepared swap, and the screen can\'t be dismissed while the swap is going out',
    leftFn && count1(modal, /\.goodUntil\b/g) === 1 && count1(modal, /\bprepared\.at\b/g) === 0 &&
      /const handleConfirm = \(prepared: PreparedXSwap\) => \{\s*if \(reviewLeftMs\(prepared, Date\.now\(\)\) === 0\) \{\s*setExpiredNote\(true\)\s*backForFreshQuote\(\)\s*return\s*\}\s*handleSend\(prepared, false\)\s*\}/.test(modal) &&
      margin > 0 && margin * 4 <= cfg.XSWAP_REVIEW_MAX_AGE_MS && margin * 4 <= cfg.XSWAP_REVIEW_MIN_LEFT_MS && /const backForFreshQuote = \(\) => \{\s*setStep\(\{ kind: 'form' \}\)\s*setRequote\(\(n\) => n \+ 1\)\s*\}/.test(modal) &&
      countdown.length > 300 && /useState\(\(\) => reviewLeftMs\(prepared, Date\.now\(\)\)\)/.test(countdown) && /const ms = reviewLeftMs\(prepared, Date\.now\(\)\)\s*setLeft\(ms\)\s*if \(ms === 0\) \{\s*timer = null\s*onRunOutRef\.current\(\)\s*return\s*\}\s*timer = window\.setTimeout\(tick, ms % 1000 === 0 \? 1000 : ms % 1000\)/.test(countdown) &&
      /\{left > 0 \? \(/.test(countdown) && /\{Math\.ceil\(left \/ 1000\)\}/.test(countdown) && count1(modal, /reviewLeftMs\(/g) === 5 &&
      count1(modal, /\bset(?:Interval|Timeout)\(/g) === 3 && count1(countdown, /\bsetTimeout\(/g) === 1 && /window\.setInterval\(\(\) => \{\s*if \(document\.visibilityState === 'visible'\) setRefreshTick\(\(n\) => n \+ 1\)\s*\}, QUOTE_REFRESH_MS\)/.test(modal) &&
      /const handleReviewBack = \(prepared: PreparedXSwap\) => \{\s*if \(reviewLeftMs\(prepared, Date\.now\(\)\) === 0\) \{\s*setExpiredNote\(true\)\s*backForFreshQuote\(\)\s*return\s*\}\s*setStep\(\{ kind: 'form' \}\)\s*setRefreshTick\(\(n\) => n \+ 1\)\s*\}/.test(modal) && /onClick=\{\(\) => handleReviewBack\(step\.prepared\)\}/.test(modal) &&
      /<ReviewCountdown prepared=\{step\.prepared\} onRunOut=\{\(\) => setRanOut\(step\.prepared\)\} \/>/.test(modal) && count1(modal, /<ReviewCountdown\b/g) === 1 && /const reviewRanOut = step\.kind === 'review' && ranOut === step\.prepared/.test(modal) &&
      /disabled=\{reviewRanOut \|\| \(reviewWarn && !reviewAcked\)\}\s*onClick=\{\(\) => handleConfirm\(step\.prepared\)\}/.test(modal) && /const reviewAcked = step\.kind === 'review' && reviewAck === step\.prepared/.test(modal) && /const reviewWarn = step\.kind === 'review' && step\.prepared\.prices\.warn/.test(modal) &&
      /const broadcasting = step\.kind === 'broadcasting'/.test(modal) && /canDismiss=\{!broadcasting\}/.test(modal), `margin ${margin}`)

  const { REAL_NETWORKS } = await import('../src/lib/netprefs.ts')
  check('K9 the addresses a swap can pay are the wallet\'s own and nothing else: none outside real mode; a Bitcoin-style one derived from the seed account\'s key at the scan\'s next unused place; the others from the unlocked keys, for the real networks shown. Every coin a swap can pay names one of the wallet\'s real networks, so the table\'s keys are the ones the module looks up',
    /const ownAddresses = \(\): Partial<Record<string, string>> => \{\s*const own: Partial<Record<string, string>> = \{\}\s*if \(mode !== 'real'\) return own\s*for \(const s of slots\) \{\s*if \(s\.hw === null && s\.chain\.mainnet\) own\[s\.chain\.id\] = s\.account\.address\(0, receiveFor\(s\)\.index\)\.address\s*\}\s*if \(evmKey !== null\) for \(const c of evmChains\) if \(c\.mainnet\) own\[c\.id\] = evmKey\.address\s*if \(solKey !== null\) for \(const c of solChains\) if \(c\.mainnet\) own\[c\.id\] = solKey\.address\s*if \(tronKey !== null\) for \(const c of tronChains\) if \(c\.mainnet\) own\[c\.id\] = tronKey\.address\s*return own\s*\}/.test(dash) &&
      count1(dash, /\bown\[[^\]]+\] = /g) === 4 && cfg.XSWAP_ASSETS.every((a) => REAL_NETWORKS.includes(a.network)))
  const watch = fileCode(UI.watch)
  const hooksCode = fileCode(UI.hooks)
  check('K9b the status watcher is mounted once, told the mode and the Bitcoin-style real networks shown; a swap that ends refreshes the card its coins arrived on (the coin swapped to when paid, the coin sent when returned, both for a part of each), through the lists of shown networks alone, and with the quick look for a Bitcoin-style card. That is ALL the dashboard does when told, so being told twice of one swap (not found, then paid after all) is safe. The watcher runs while the status check still follows a swap (followedXSwaps, not only the unfinished ones), takes both the rows that changed and the time to come back from pollXSwaps, and holds no pace and no memory of its own: a coin\'s data service is asked whenever the status check asks, unless the wallet hides that network',
    count1(dash, /<XSwapWatch\b/g) === 1 && /<XSwapWatch\s+mode=\{mode\}\s+shown=\{chains\.filter\(\(c\) => c\.mainnet\)\.map\(\(c\) => c\.id\)\}\s+onSettled=\{handleSwapSettled\}\s*\/>/.test(dash) &&
      /const utxo = chains\.find\(\(c\) => c\.id === id\)\s*if \(utxo !== undefined\) return onRefreshChain\(utxo, \{ quick: true \}\)/.test(dash) &&
      /const handleSwapSettled = \(row: XSwapRecord\): void => \{\s*if \(row\.state === 'paid' \|\| row\.state === 'part'\) refreshNetwork\(xswapAsset\(row\.to\)\?\.network\)\s*if \(row\.state === 'refunded' \|\| row\.state === 'part'\) refreshNetwork\(row\.from\)\s*\}/.test(dash) &&
      /if \(!waiting \|\| mode !== 'real'\) return/.test(watch) && count1(watch, /if \(stopped \|\| document\.visibilityState !== 'visible'\) return/g) === 2 &&
      /txSeen: \(from: XSwapFrom, txid: string\) => \{\s*if \(!shownRef\.current\.includes\(from\)\) \{\s*return Promise\.reject\(new Error\('[^']*'\)\)\s*\}\s*return getClient\(CHAINS\[from\]\)\.txSeen\(txid\)\s*\},/.test(watch) &&
      /for \(const row of changed\) if \(xswapFinished\(row\.state\)\) onSettledRef\.current\(row\)/.test(watch) &&
      /const followed = useFollowedXSwaps\(\)\s*const waiting = followed\.length > 0/.test(watch) && /export function useFollowedXSwaps\(\): XSwapRecord\[\] \{\s*const revision = useXSwapsRevision\(\)\s*return useMemo\(\(\) => followedXSwaps\(\), \[revision\]\)\s*\}/.test(hooksCode) &&
      /const \{ changed, next \} = await pollXSwaps\(/.test(watch) && count1(watch, /pollXSwaps\(/g) === 1 && !/unfinishedXSwaps|useUnfinishedXSwaps/.test(watch + hooksCode) &&
      !/SEEN_EVERY|seenAsked|paceOf|PACE_|new Map<string, number>/.test(watch) && count1(watch, /\.txSeen\(/g) === 1)

  // The fee name's record (2026-12-16) names the owner's own address on the swap network, twice: who owns
  // the record, and where the fee is paid. Written in xswapcfg.ts, read from there by the screens and the
  // checks, and nowhere else: not in another source file, a check, or a recorded answer, which stay
  // strangers' with made-up addresses, nor in a document, the site, the extension's files or ops/ (where they
  // are present): the public may name the fee name, never copy the address. Every text file of the project is
  // read, in either letter case; builds, copies and installed packages are not the project's own files.
  const SKIP_AT_ROOT = new Set(['.git', 'node_modules', 'dist', 'dist-extension', 'public-snapshot', '.claude', '.netlify'])
  const TEXT = /\.(?:md|ts|tsx|js|mjs|cjs|json|html|css|sh|awk|ya?ml|toml|txt|conf|svg|webmanifest)$|(?:^|\/)(?:_headers|_redirects|LICENSE)$/
  const everyFile = (dir) =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const path = dir === '.' ? e.name : `${dir}/${e.name}`
      if (e.isDirectory()) return e.name === 'node_modules' || (dir === '.' && SKIP_AT_ROOT.has(e.name)) ? [] : everyFile(path)
      return e.isFile() && TEXT.test(path) ? [path] : []
    })
  const pinned = [cfg.XSWAP_NAME_OWNER, cfg.XSWAP_NAME_PAYS]
  const scanned = everyFile('.').filter((f) => f !== 'src/lib/xswapcfg.ts')
  const mustRead = ['scripts/fixtures/thorchain-answers.json', 'scripts/check-xswap.mjs', 'src/components/XSwapModal.tsx', 'README.md', 'CLAUDE.md', 'PRIVACY.md', 'TRADEMARK.md', 'docs/cross-chain-swap.md', 'docs/extension.md', 'site/index.html', 'extension/store/description.txt', ...(existsSync('ops') ? ['ops/infrastructure.md', 'ops/cross-chain-swap-design.md'] : [])]
  const pinHolders = scanned.filter((f) => pinned.some((a) => typeof a === 'string' && a !== '' && fileText(f).toLowerCase().includes(a.toLowerCase())))
  check(`K10 the two addresses of the wallet's fee record, its owner and the one it pays, are written in xswapcfg.ts and in no other file of the project (${scanned.length} read, in either letter case: the code, the checks and their recorded answers, the documents, the site, the extension's files${existsSync('ops') ? ' and ops/' : ''}): the screens and the checks read them from there, and the public may name the fee name but never copy the address`,
    cfg.xswapOn?.() === true && pinned.every((a) => typeof a === 'string' && a !== '' && fileText('src/lib/xswapcfg.ts').includes(a)) &&
      scanned.length > 200 && mustRead.every((f) => scanned.includes(f)) && pinHolders.length === 0,
    [...pinHolders, ...mustRead.filter((f) => !scanned.includes(f)).map((f) => `not read: ${f}`)].join(', '))
})
// K8 runs the project's own XSwapWatch, with React, over a page just large
// enough for a component that renders nothing. Its timers fire only when
// told, the clock is this suite's, and the network is section H's fake one.
// The watcher keeps time and nothing else: when to look again is the status
// check's own answer, so a case here compares the one timer the watcher
// holds with what pollXSwaps names at that same moment (`named`).
await group('K8', async () => {
  await fresh()
  let timers = []
  let nextTimer = 1
  const listeners = new Set()
  const el = (name, type = 1) => ({
    nodeType: type, nodeName: name, tagName: name, namespaceURI: 'http://www.w3.org/1999/xhtml', childNodes: [], firstChild: null, lastChild: null, parentNode: null, style: {}, textContent: '',
    addEventListener() {}, removeEventListener() {}, appendChild: (c) => c, removeChild: (c) => c, insertBefore: (c) => c, setAttribute() {}, removeAttribute() {}, contains: () => true, focus() {}, hasAttribute: () => false, getAttribute: () => null,
  })
  const page = {
    ...el('#document', 9), visibilityState: 'visible',
    addEventListener: (type, fn) => { if (type === 'visibilitychange') listeners.add(fn) },
    removeEventListener: (type, fn) => { if (type === 'visibilitychange') listeners.delete(fn) },
    createElement: (name) => ({ ...el(String(name).toUpperCase()), ownerDocument: page }),
  }
  page.documentElement = { ...el('HTML'), ownerDocument: page }
  page.body = { ...el('BODY'), ownerDocument: page }
  page.activeElement = page.body
  const win = {
    setTimeout: (fn, delay) => { const id = nextTimer++; timers.push({ id, fn, delay: delay ?? 0 }); return id },
    clearTimeout: (id) => { timers = timers.filter((t) => t.id !== id) },
    addEventListener() {}, removeEventListener() {}, document: page, location: { protocol: 'https:' }, HTMLIFrameElement: class {}, getSelection: () => null,
  }
  page.defaultView = win
  const before = { window: globalThis.window, document: globalThis.document, act: globalThis.IS_REACT_ACT_ENVIRONMENT, navigator: globalThis.navigator }
  if (before.navigator === undefined) globalThis.navigator = { userAgent: 'node' }
  win.navigator = globalThis.navigator
  globalThis.window = win
  globalThis.document = page
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const plainFetch = globalThis.fetch
  const steadyClock = Date.now
  // Roots still mounted when a case stops the group early: they are unmounted
  // before the page goes, so a watcher left behind can't act in a later group.
  const mounted = new Set()
  let unmountAll = async () => undefined
  try {
    const { createElement, act } = await import('react')
    unmountAll = async () => {
      // act() hands back a thenable without .catch; a root that fails to
      // unmount must not hide why the group stopped.
      for (const root of mounted) {
        try {
          await act(async () => { root.unmount(); await pause(10) })
        } catch {
          // the group's own failure is the one reported
        }
      }
      mounted.clear()
    }
    const { createRoot } = await import('react-dom/client')
    const { default: XSwapWatch } = await import('../src/components/XSwapWatch.tsx')
    const settled = []
    // the watcher as the dashboard mounts it, on a root of its own; unmounting it is what a lock does
    const mount = () => {
      const root = createRoot({ ...el('DIV'), ownerDocument: page })
      mounted.add(root)
      return {
        show: (props = {}) => act(async () => {
          root.render(createElement(XSwapWatch, { mode: 'real', shown: ['btc', 'ltc', 'doge'], onSettled: (r) => settled.push(r), ...props }))
          await pause(40)
        }),
        unmount: () => act(async () => { mounted.delete(root); root.unmount(); await pause(60) }),
      }
    }
    const setVisible = (on) => act(async () => {
      page.visibilityState = on ? 'visible' : 'hidden'
      for (const fn of [...listeners]) fn()
      await pause(20)
    })
    // up to 15 s of real time: the first check also loads the swap module
    const until = async (cond) => { for (let i = 0; i < 750 && !cond(); i++) await pause(20); return cond() }
    // fire the one timer the watcher holds, once the time it was set for has passed, and wait for what it
    // started (the status check keeps time itself, by the same clock: a timer fired early finds nothing due).
    // `rest`: how long to wait after `done` holds, for a case where the end of the check sets no timer to see
    const fire = async (done, rest = 40) => {
      const t = timers.shift()
      if (t === undefined) throw new Error('the watcher had no check due')
      clock += t.delay
      await act(async () => { t.fn(); await until(done); await pause(rest) })
    }
    const armed = () => timers.length === 1
    // What the status check itself names as the wait, asked at this same moment: nothing is due, so it asks no one.
    const named = async () => {
      const n = asked.length
      const r = await poll()
      return asked.length === n && r !== null && typeof r === 'object' && 'next' in r ? r.next : 'asked the network, or stopped'
    }
    const statusAbout = (from = 0) => asked.slice(from).filter((q) => q.kind === 'status').map((q) => q.tail.toLowerCase())
    // the rounds that asked about each swap: their questions to the first operator (from an hour old a swap
    // still under way is asked of the second as well: audit 2026-12-16, core-4)
    const roundsAbout = (from = 0) => asked.slice(from).filter((q) => q.kind === 'status' && q.server === 0).map((q) => q.tail.toLowerCase())
    const strays = unexpected.length
    const sentBefore = requests.length

    const first = mount()
    await first.show()
    check('K8 the status watcher, run for real: with no swap to follow it holds no timer, listens for nothing and asks nothing', timers.length === 0 && listeners.size === 0 && asked.length === 0 && requests.length === sentBefore, `${timers.length} timer(s), ${asked.length} asked`)

    const row = rowFor('paid btc>ltc')
    await act(async () => { xlog.recordXSwap(row, sec.storeSession()); await pause(40) })
    const due = timers.length === 1 && timers[0].delay === 0
    // the page hides, and the timer already set fires before the browser says so
    const held = timers.shift()
    page.visibilityState = 'hidden'
    await act(async () => { held?.fn(); await pause(120) })
    const firedHidden = asked.length
    await setVisible(false)
    const whileHidden = timers.length
    clock += 10 * MINUTE
    await act(async () => { await pause(80) })
    check('K8b a swap recorded in this window makes a check due at once; a timer that fires on a hidden page asks nothing, with the page hidden there is no timer at all, and ten minutes on nothing has been asked of anyone',
      due && firedHidden === 0 && whileHidden === 0 && timers.length === 0 && asked.length === 0 && requests.length === sentBefore, `due ${due}, ${firedHidden} asked by a timer on a hidden page, ${whileHidden} timer(s) hidden, ${asked.length} asked`)
    await setVisible(true)
    const dueAgain = timers.length === 1 && timers[0].delay === 0
    await first.show({ mode: 'practice' })
    const inPractice = timers.length
    await act(async () => { await pause(80) })
    check('K8c shown again, the check that came due is set; in practice mode the watcher holds no timer and no listener, and asks nothing', dueAgain && inPractice === 0 && listeners.size === 0 && asked.length === 0 && requests.length === sentBefore,
      `due ${dueAgain}, ${inPractice} timer(s) in practice, ${asked.length} asked`)

    await first.show()
    await fire(armed)
    const waitNamed = await named()
    check('K8d visible, unlocked and in real mode it asks the swap network where that swap stands, and asks no one anything else (no coin\'s data service, no price); a swap the network has not seen yet stays as it is, and the watcher\'s one timer is set for the time the status check names: 30 seconds for a swap this new',
      count('status') >= 1 && asked.every((r) => r.kind === 'status' && r.tail.toLowerCase() === row.txid) && requests.length - sentBefore === asked.length && unexpected.length === strays &&
        xlog.findXSwap('btc', row.txid)?.state === 'sent' && settled.length === 0 && timers.length === 1 && timers[0].delay === 30_000 && waitNamed === 30_000, `${big(asked.map((r) => r.kind))} | ${timers.map((t) => t.delay).join()} | named ${waitNamed}`)

    world.statuses[row.txid] = S('paid btc>ltc').answer
    await fire(() => settled.length >= 1)
    const ended = xlog.findXSwap('btc', row.txid)
    check('K8e when the network reports it paid, the record moves to paid, the dashboard is told once, with that row, and with nothing left to follow the watcher stops: no timer, no listener',
      ended?.state === 'paid' && settled.length === 1 && settled[0].txid === row.txid && settled[0].state === 'paid' && timers.length === 0 && listeners.size === 0, `${ended?.state} | ${settled.length} told | ${timers.length} timer(s)`)

    await act(async () => { xlog.recordXSwap(rowOf({ txid: txidOf('k8 a second swap') }), sec.storeSession()); await pause(40) })
    const watching = timers.length === 1 && listeners.size === 1
    const askedBefore = asked.length
    await first.unmount()
    check('K8f a lock unmounts the dashboard and the watcher with it: its timer and its listener go, and nothing more is asked', watching && timers.length === 0 && listeners.size === 0 && asked.length === askedBefore && unexpected.length === strays, `${watching} | ${timers.length} | ${listeners.size}`)

    // The coin's own data service is another matter from the swap network's
    // servers: pollXSwaps asks it one thing, about a swap the swap network
    // still hasn't seen after half an hour. This suite's network answers
    // only as the swap servers and the price service, so a request to
    // anyone else lands in `unexpected` and gets no answer, which the
    // wallet must read as "couldn't tell".
    await fresh()
    const told = settled.length
    const second = mount()
    const old = rowOf({ txid: txidOf('k8 unseen for half an hour') })
    xlog.recordXSwap(old, sec.storeSession())
    clock += 31 * MINUTE
    const elsewhere = () => unexpected.slice(strays)
    await second.show({ shown: [] })
    await fire(armed)
    check('K8g a swap the swap network still hasn\'t seen after half an hour, on a network the wallet has hidden: the swap network is asked and the coin\'s data service is not (a hidden network is never asked anything); the swap stays as it is',
      count('status') >= 1 && elsewhere().length === 0 && xlog.findXSwap('btc', old.txid)?.state === 'sent' && timers.length === 1 && timers[0].delay === 30_000, `${count('status')} status, elsewhere: ${elsewhere().slice(0, 2).join(' ')}`)
    await second.show()
    await fire(armed)
    const atFirst = elsewhere().length
    clock += 5 * MINUTE
    await fire(armed)
    const fiveOn = elsewhere().length - atFirst
    clock += 6 * MINUTE
    await fire(armed)
    const pastTen = elsewhere().slice(atFirst + fiveOn)
    // the failover's start-up probe asks each service its tip height before the first question
    const own = (u) => CHAINS.btc.providers.some((pr) => u === `${pr.base}/tx/${old.txid}` || u === `${pr.base}/blocks/tip/height`)
    const about = (list) => list.filter((u) => u.endsWith(`/tx/${old.txid}`)).length
    check('K8h shown again, Bitcoin\'s own data services are asked whether that payment ever reached its network (the transaction by its id, never its status page, which answers for any id), and no one else is asked. Not at once: "not asked" was a "couldn\'t tell", and after one the status check waits ten minutes, so the check half a minute on and the one five minutes after it ask no data service, and the one past ten minutes does (Dogecoin\'s first service allows about a hundred questions an hour for the whole wallet). That wait is the status check\'s: the watcher passes every question on. No answer is "couldn\'t tell" again: the swap stays as it is and the dashboard is told nothing',
      atFirst === 0 && fiveOn === 0 && about(pastTen) >= 1 && elsewhere().every(own) &&
        xlog.findXSwap('btc', old.txid)?.state === 'sent' && settled.length === told, `${atFirst} asked at first, ${fiveOn} five minutes on, ${pastTen.length} past ten (${about(pastTen)} about it) | ${xlog.findXSwap('btc', old.txid)?.state} | ${elsewhere().filter((u) => !own(u)).slice(0, 2).join(' ')}`)
    await second.unmount()

    // --- the wait is the status check's, whatever it is --------------------
    await fresh()
    const third = mount()
    const twoHours = rowOf({ txid: txidOf('k8 two hours old'), ts: clock - 2 * HOUR, state: 'seen' })
    xlog.recordXSwap(twoHours, sec.storeSession())
    world.statuses[twoHours.txid] = stageOf(twoHours, 'seen')
    await third.show()
    await fire(armed)
    const fiveMinutes = timers[0]?.delay
    const fiveNamed = await named()
    check('K8i the watcher has no pace of its own: for a swap two hours old its one timer is set five minutes out, which is the time the status check names (it used to look every 30 seconds whatever it was told)',
      timers.length === 1 && fiveMinutes === 5 * MINUTE && fiveNamed === 5 * MINUTE && roundsAbout().join() === twoHours.txid && [...new Set(statusAbout())].join() === twoHours.txid, `timer ${fiveMinutes}, named ${fiveNamed}`)
    await third.unmount()

    await fresh()
    const fourth = mount()
    const ancient = rowOf({ txid: txidOf('k8 forty days old'), ts: clock - 40 * DAY, state: 'paying' })
    xlog.recordXSwap(ancient, sec.storeSession())
    world.statuses[ancient.txid] = stageOf(ancient, 'paying')
    await fourth.show()
    await fire(() => count('status') >= 1, 250)
    const afterOnce = { timers: timers.length, listening: listeners.size, named: await named() }
    await setVisible(false)
    await setVisible(true)
    const afterShow = timers.length
    clock += DAY
    await act(async () => { await pause(80) })
    const askedOnce = roundsAbout().join() === ancient.txid && [...new Set(statusAbout())].join() === ancient.txid
    const mark = asked.length
    const beside = rowOf({ txid: txidOf('k8 a new swap beside an old one') })
    await act(async () => { xlog.recordXSwap(beside, sec.storeSession()); await pause(40) })
    const woken = timers.length === 1 && timers[0].delay === 0
    await fire(armed)
    check('K8j a swap over 30 days old is asked about once in an unlock, and after that check the status check names no time: the watcher then holds no timer at all (it stays mounted and listening; the page hiding and showing again sets none; a day on nothing more has been asked). A swap recorded then makes a check due at once, and that check asks about the new swap alone',
      afterOnce.timers === 0 && afterOnce.listening === 1 && afterOnce.named === null && afterShow === 0 && askedOnce && woken && statusAbout(mark).join() === beside.txid && timers.length === 1 && timers[0].delay === 30_000,
      `${afterOnce.timers} timer(s) after the one check, named ${afterOnce.named}, ${afterShow} after showing again, woken ${woken}, then asked ${statusAbout(mark).length}`)
    await fourth.unmount()

    // --- a swap the wallet could not find is still followed -----------------
    await fresh()
    const fifth = mount()
    const gone = rowOf({ txid: txidOf('k8 not found'), ts: clock - 3 * DAY, state: 'lost' })
    xlog.recordXSwap(gone, sec.storeSession())
    await fifth.show()
    const atUnlock = timers.length === 1 && timers[0].delay === 0 && listeners.size === 1
    await fire(armed)
    const sixHours = timers[0]?.delay
    const sixNamed = await named()
    check('K8k a wallet whose only swap is one it could not find is still watched (it used to be left alone for good): mounting the watcher, which is what an unlock does, makes a check due at once; both swap servers are asked about that swap; it stays as it is, and the next check is six hours on, as the status check names',
      atUnlock && count('status', 0) === 1 && count('status', 1) === 1 && statusAbout().every((id) => id === gone.txid) && xlog.findXSwap('btc', gone.txid)?.state === 'lost' && settled.length === told && sixHours === 6 * HOUR && sixNamed === 6 * HOUR,
      `due at unlock ${atUnlock}, ${count('status', 0)}+${count('status', 1)} asked, timer ${sixHours}, named ${sixNamed}`)
    const beforeReopen = asked.length
    const reopened = await act(async () => { const ok = await xlog.reopenXSwap('btc', gone.txid, sec.storeSession()); await pause(40); return ok })
    const wokenBySend = timers.length === 1 && timers[0].delay === 0
    await fire(armed)
    check('K8l a swap put back to "sent" (a fresh review is sending a swap the wallet had called not found; no status answer ever does that to a row) makes a check due at once. The status check decides what that check asks: this swap was asked about a moment ago, so nothing, and the next is 30 minutes on for a swap three days old',
      reopened === true && wokenBySend && xlog.findXSwap('btc', gone.txid)?.state === 'sent' && asked.length === beforeReopen && timers.length === 1 && timers[0].delay === 30 * MINUTE, `reopened ${reopened}, woken ${wokenBySend}, ${asked.length - beforeReopen} asked, timer ${timers[0]?.delay}`)
    await fifth.unmount()

    await fresh()
    const sixth = mount()
    const settledForGood = rowOf({ txid: txidOf('k8 not found, confirmed'), ts: clock - 20 * DAY, state: 'lost' })
    xlog.recordXSwap(settledForGood, sec.storeSession())
    await xlog.updateXSwap('btc', settledForGood.txid, { final: true }, sec.storeSession())
    await sixth.show()
    await act(async () => { await pause(80) })
    check('K8l2 ...and one whose "not found" a later check confirmed is followed no more: with only that swap the watcher holds no timer and no listener, and asks nothing',
      xlog.findXSwap('btc', settledForGood.txid)?.final === true && xlog.followedXSwaps().length === 0 && timers.length === 0 && listeners.size === 0 && asked.length === 0, `${timers.length} timer(s), ${listeners.size} listener(s), ${asked.length} asked`)
    await sixth.unmount()

    // --- more swaps than one check asks about --------------------------------
    await fresh()
    const seventh = mount()
    const six = Array.from({ length: 6 }, (_, i) => rowOf({ txid: txidOf(`k8 batch ${i}`), ts: clock - i * 1000 }))
    for (const r of six) xlog.recordXSwap(r, sec.storeSession())
    // the first check finds the newest swap seen: a write of the status check's own, in the middle of the two batches
    world.statuses[six[0].txid] = stageOf(six[0], 'seen')
    await seventh.show()
    await fire(armed)
    const firstBatch = statusAbout()
    const movedOn = xlog.findXSwap('btc', six[0].txid)?.state
    const gap = timers[0]?.delay
    await fire(armed)
    const secondBatch = statusAbout().slice(firstBatch.length)
    check('K8m with six swaps due, one check asks about four (the newest first) and the watcher comes back five seconds later for the other two, as the status check says: an unlock with many swaps doesn\'t put every question to the servers at once. The first check moved a swap on, and that write of its own did not bring the second check forward (only a swap no check has been told of does)',
      firstBatch.join() === six.slice(0, 4).map((r) => r.txid).join() && movedOn === 'seen' && gap === 5000 && secondBatch.slice().sort().join() === six.slice(4).map((r) => r.txid).sort().join() && timers.length === 1 && timers[0].delay === 25_000,
      `first ${firstBatch.length}, then after ${gap} ms ${secondBatch.length}; newest now ${movedOn}; next ${timers[0]?.delay}`)
    await seventh.unmount()

    // --- one swap can end twice ----------------------------------------------
    // Bitcoin's own data services, for this one case: they answer for that
    // payment and for their tip height, as told. Everything else goes to the
    // suite's network as before.
    await fresh()
    const eighth = mount()
    const late = rowOf({ txid: txidOf('k8 found after all'), ts: clock - 31 * MINUTE })
    xlog.recordXSwap(late, sec.storeSession())
    let chainShows = false
    const serviceAsks = []
    globalThis.fetch = async (url, init) => {
      const u = String(url)
      const pr = CHAINS.btc.providers.find((x) => u.startsWith(`${x.base}/`))
      if (pr === undefined) return plainFetch(url, init)
      if (u === `${pr.base}/blocks/tip/height`) return new Response('900000')
      if (u !== `${pr.base}/tx/${late.txid}`) return plainFetch(url, init)
      serviceAsks.push(clock)
      return chainShows ? new Response(JSON.stringify({ txid: late.txid })) : new Response('Transaction not found', { status: 404 })
    }
    const toldBefore = settled.length
    await eighth.show()
    await fire(armed)
    const noted = xlog.findXSwap('btc', late.txid)
    clock += 10 * MINUTE
    await fire(() => settled.length > toldBefore)
    const calledLost = { state: xlog.findXSwap('btc', late.txid)?.state, told: settled.slice(toldBefore).map((r) => `${r.state} ${r.txid === late.txid}`).join(), asks: serviceAsks.length, timer: timers[0]?.delay }
    tellBoth({ [late.txid]: stageOf(late, 'paid') })
    chainShows = true
    await fire(() => settled.length > toldBefore + 1)
    const twice = settled.slice(toldBefore)
    globalThis.fetch = plainFetch
    check('K8n one swap can end twice, and the dashboard is told both times, so what it does when told must be safe to do again (K9b). Half an hour after a swap was sent, with both swap servers and Bitcoin\'s data service (asked twice, ten minutes apart) never having seen it, the record says not found and the dashboard is told; the swap is still followed, six hours on. Then both swap servers report it paid and the data service shows the payment: the record moves to paid, the dashboard is told again, of the same swap, and with nothing left to follow the watcher stops',
      noted?.state === 'sent' && noted.unseenAt !== undefined && calledLost.state === 'lost' && calledLost.told === 'lost true' && calledLost.asks === 2 && serviceAsks[1] - serviceAsks[0] >= 10 * MINUTE && calledLost.timer === 6 * HOUR &&
        twice.map((r) => r.state).join() === 'lost,paid' && twice.every((r) => r.txid === late.txid) && xlog.findXSwap('btc', late.txid)?.state === 'paid' && timers.length === 0 && listeners.size === 0,
      `${big(calledLost)} | then ${twice.map((r) => r.state).join()} | ${timers.length} timer(s)`)
    await eighth.unmount()

    // --- a check that fails --------------------------------------------------
    // The device's clock fails for as long as the status check is the one
    // reading it: the check throws before it has asked anything or said when
    // to come back. The watcher's own reads of the clock are untouched.
    await fresh()
    const ninth = mount()
    const young = rowOf({ txid: txidOf('k8 a check that throws') })
    xlog.recordXSwap(young, sec.storeSession())
    await ninth.show()
    let thrown = 0
    Date.now = () => {
      if (String(new Error().stack).includes('pollXSwaps')) { thrown++; throw new Error('this device has no clock just now') }
      return clock
    }
    try {
      await fire(armed)
    } finally {
      Date.now = steadyClock
    }
    const afterThrow = { timer: timers[0]?.delay, asked: asked.length }
    await fire(armed)
    check('K8o a check that fails before it can say when to come back (here the status check itself throws) changes nothing and is tried again 30 seconds on; that try goes through and the usual wait follows',
      thrown >= 1 && afterThrow.timer === 30_000 && afterThrow.asked === 0 && statusAbout().join() === young.txid && xlog.findXSwap('btc', young.txid)?.state === 'sent' && timers.length === 1 && timers[0].delay === 30_000 && unexpected.length === strays + elsewhere().length,
      `threw ${thrown} time(s), then a timer of ${afterThrow.timer} with ${afterThrow.asked} asked; after it ${statusAbout().length} asked, timer ${timers[0]?.delay}`)
    await ninth.unmount()

    // --- an answer that arrives after the watcher has gone --------------------
    // The dashboard unmounts while a check is out (here with the unlock left
    // as it was, so the status check still writes): the answer ends the swap,
    // and the dashboard that is gone is not told.
    await fresh()
    const tenth = mount()
    const ending = rowOf({ txid: txidOf('k8 ends after the dashboard went') })
    xlog.recordXSwap(ending, sec.storeSession())
    let answerIt = null
    world.over[0].status = () => new Promise((resolve) => { answerIt = () => resolve(json(stageOf(ending, 'paid'))) })
    const toldBeforeGone = settled.length
    await tenth.show()
    await fire(() => answerIt !== null)
    const outWhileMounted = answerIt !== null && settled.length === toldBeforeGone
    await tenth.unmount()
    answerIt?.()
    await until(() => xlog.findXSwap('btc', ending.txid)?.state === 'paid')
    await pause(150)
    check('K8p a check still out when the dashboard unmounts, whose answer ends the swap: the record moves to paid (that unlock still stands), and the dashboard that has gone is not told, so nothing it would do when told (a card refresh) runs after it has gone; no timer is left',
      outWhileMounted && xlog.findXSwap('btc', ending.txid)?.state === 'paid' && settled.length === toldBeforeGone && timers.length === 0 && listeners.size === 0,
      `${xlog.findXSwap('btc', ending.txid)?.state} | told ${settled.length - toldBeforeGone} time(s) after it went | ${timers.length} timer(s)`)

    // --- a clock put back while the page was hidden --------------------------
    // The wait until the next check was a date alone, so put back an hour the
    // clock held a swap's status for that hour once the page had been left and
    // shown again (review 2026-12-24).
    await fresh()
    const eleventh = mount()
    const setBack = rowOf({ txid: txidOf('k8 the clock put back') })
    xlog.recordXSwap(setBack, sec.storeSession())
    await eleventh.show()
    await fire(armed)
    const usual = timers[0]?.delay
    const askedByThen = statusAbout().length
    await setVisible(false)
    clock -= 60 * MINUTE
    await setVisible(true)
    const afterBack = { timers: timers.length, wait: timers[0]?.delay }
    // looked at for less than that wait, left, and shown again: the wait goes on, it doesn't start over
    clock += 20_000
    await setVisible(false)
    clock += 5_000
    await setVisible(true)
    const goesOn = timers[0]?.delay
    await fire(armed)
    const askedAgain = statusAbout().length - askedByThen
    clock += 60 * MINUTE
    check('K8q the device\'s clock put back an hour while the page was hidden: shown again, the next check is still at most the usual 30 seconds away, counted on through a page looked at for less than that at a time (it started over at every look until the clock caught up), and it asks about the swap',
      usual === 30_000 && afterBack.timers === 1 && afterBack.wait === 30_000 && goesOn === 5_000 && askedAgain >= 1, `usual ${usual}, then ${afterBack.wait}, 25 seconds on ${goesOn}; ${askedAgain} asked`)
    await eleventh.unmount()

    // --- the review's countdown, run for real --------------------------------
    // The swap screen's own ReviewCountdown, rendered with React on nodes that
    // hold their children and text (the watcher above renders nothing and
    // needs none). The clock is this suite's; each step fires the one timer
    // the countdown holds and moves the clock by its delay, as a browser would.
    const node = (nodeName, nodeType = 1) => ({
      nodeType, nodeName, tagName: nodeName, namespaceURI: 'http://www.w3.org/1999/xhtml', childNodes: [], parentNode: null, style: {}, attrs: {}, nodeValue: null, ownerDocument: page,
      get firstChild() { return this.childNodes[0] ?? null },
      get lastChild() { return this.childNodes[this.childNodes.length - 1] ?? null },
      get nextSibling() { const up = this.parentNode; return up === null ? null : (up.childNodes[up.childNodes.indexOf(this) + 1] ?? null) },
      get textContent() { return this.nodeType === 3 ? this.nodeValue : this.childNodes.map((c) => c.textContent).join('') },
      set textContent(v) {
        for (const c of this.childNodes) c.parentNode = null
        this.childNodes = []
        if (v !== '' && v !== null) this.appendChild(Object.assign(node('#text', 3), { nodeValue: String(v) }))
      },
      appendChild(c) { c.parentNode?.removeChild(c); this.childNodes.push(c); c.parentNode = this; return c },
      insertBefore(c, ref) { c.parentNode?.removeChild(c); const i = ref == null ? -1 : this.childNodes.indexOf(ref); this.childNodes.splice(i < 0 ? this.childNodes.length : i, 0, c); c.parentNode = this; return c },
      removeChild(c) { this.childNodes = this.childNodes.filter((x) => x !== c); c.parentNode = null; return c },
      setAttribute(k, v) { this.attrs[k] = String(v) }, removeAttribute(k) { delete this.attrs[k] }, getAttribute(k) { return this.attrs[k] ?? null }, hasAttribute(k) { return k in this.attrs },
      addEventListener() {}, removeEventListener() {}, contains: () => true, focus() {},
    })
    page.createElement = (name) => node(String(name).toUpperCase())
    page.createTextNode = (text) => Object.assign(node('#text', 3), { nodeValue: String(text) })
    const { ReviewCountdown, reviewLeftMs } = await import('../src/components/XSwapModal.tsx')
    const RAN_OUT = 'This review has run out, because swap prices move. Go back for a fresh quote.'
    const goodFor = (s) => `This review is good for another ${s} s.`
    // The review around the countdown, counting its own renders: a second
    // passing must re-render the countdown's line and nothing else.
    const countdown = async (prepared) => {
      timers = []
      const box = node('DIV')
      const root = createRoot(box)
      mounted.add(root)
      const seen = { renders: 0, ranOut: 0 }
      const Review = () => {
        seen.renders++
        return createElement(ReviewCountdown, { prepared, onRunOut: () => seen.ranOut++ })
      }
      await act(async () => { root.render(createElement(Review)); await pause(10) })
      const step = async () => {
        const t = timers.shift()
        if (t === undefined) return false
        clock += t.delay
        await act(async () => { t.fn(); await pause(5) })
        return true
      }
      // the line that counts each second, and beside it the live region a screen reader hears (audit 2026-12-16, screens-3)
      const line = () => box.childNodes[0]
      const region = () => box.childNodes[1]
      return { box, seen, step, line, region, role: () => line()?.attrs.role, unmount: () => act(async () => { mounted.delete(root); root.unmount(); await pause(10) }) }
    }

    const start = clock
    const half = await countdown({ at: start - 20_500, goodUntil: start - 20_500 + cfg.XSWAP_REVIEW_MAX_AGE_MS })
    const read = []
    // what the live region held, each time it changed, with how much of the review was left then
    const heardAt = []
    const listen = () => { const t = half.region()?.textContent ?? null; if (heardAt.length === 0 || heardAt[heardAt.length - 1].text !== t) heardAt.push({ text: t, left: start - 20_500 + 57_000 - clock }) }
    read.push({ text: half.line()?.textContent, wait: timers[0]?.delay })
    listen()
    for (let i = 0; i < 2 && (await half.step()); i++) { read.push({ text: half.line()?.textContent, wait: timers[0]?.delay }); listen() }
    let steps = 0
    while (timers.length > 0 && steps < 100) { await half.step(); listen(); steps++ }
    const regionAttrs = half.region()?.attrs ?? {}
    const atEnd = { text: half.line()?.textContent, role: half.role() ?? null, timers: timers.length, ranOut: half.seen.ranOut, renders: half.seen.renders, at: clock - start, nodes: half.box.childNodes.length }
    await half.unmount()
    check('K7c the review\'s countdown, run for real: a review 20.5 s into its minute shows the time Confirm will still send it (its deadline less the 3 s margin) in whole seconds rounded up, 37 s, and wakes when that number is next due to change (half a second on, then each second); it counts down to the moment the margin begins and then says the review has run out, holds no timer, and tells the review once. The review around it rendered once in all that time: a second passing re-renders the countdown\'s line alone',
      big(read) === big([{ text: goodFor(37), wait: 500 }, { text: goodFor(36), wait: 1000 }, { text: goodFor(35), wait: 1000 }]) &&
        atEnd.text === RAN_OUT && atEnd.role === null && atEnd.nodes === 2 && atEnd.timers === 0 && atEnd.ranOut === 1 && atEnd.renders === 1 && atEnd.at === 36_500 &&
        reviewLeftMs({ at: start, goodUntil: start + 60_000 }, start + 56_999) === 1 && reviewLeftMs({ at: start, goodUntil: start + 60_000 }, start + 57_000) === 0,
      `${big(read)} | at the end: ${big(atEnd)}`)
    // Audit 2026-12-16, screens-3: the countdown is a timer, which a screen reader never speaks, and at zero it
    // became a status in the same node, words and all, which is not reliably spoken either.
    check('K7e ...and beside that line, a live region of its own (a polite status, shown to no one) says what a screen reader should hear of the time, each thing once and nothing between: that the review is ready, with the seconds it arrived with (37), and five seconds on nothing more, so no old figure stays; that less than 15 seconds are left; that it has run out. The line that counts each second is a timer, never spoken, and at zero it turns into plain words, not a second status',
      big(heardAt.map((h) => h.text)) === big(['The review is ready. It can be confirmed for another 37 seconds.', '', 'Less than 15 seconds are left to confirm this swap.', RAN_OUT]) &&
        heardAt[1].left <= 32_000 && heardAt[1].left > 30_000 && heardAt[2].left < 15_000 && heardAt[2].left >= 14_000 && heardAt[3].left === 0 &&
        regionAttrs.role === 'status' && regionAttrs['aria-live'] === 'polite' && regionAttrs.class === 'visually-hidden' && read.every((r) => typeof r.text === 'string' && /^This review is good for another \d+ s\.$/.test(r.text)),
      `${big(heardAt)} | ${big(regionAttrs)}`)

    const sideways = []
    for (const [label, prepared] of [
      ['a clock set back since', { at: clock + 5_000, goodUntil: clock + 65_000 }],
      ['past the module\'s age limit, whatever the deadline says', { at: clock - 61_000, goodUntil: clock + 60_000 }],
      ['at the margin', { at: clock - 57_000, goodUntil: clock + 3_000 }],
    ]) {
      const c = await countdown(prepared)
      sideways.push(`${label}: ${c.line()?.textContent === RAN_OUT ? 'run out' : c.line()?.textContent} ${c.seen.ranOut} ${timers.length}${c.region()?.textContent === RAN_OUT ? '' : ` (heard: ${c.region()?.textContent})`}`)
      await c.unmount()
    }
    check('K7d a review the clock puts before its own start (the clock was set back), one past the swap module\'s age limit whatever its deadline says, and one already at the margin show "run out" at once, tell the review once and hold no timer: the screen refuses what the module would refuse, and a moved clock never reads as more time',
      big(sideways) === big(['a clock set back since: run out 1 0', 'past the module\'s age limit, whatever the deadline says: run out 1 0', 'at the margin: run out 1 0']), big(sideways))
  } finally {
    await unmountAll()
    globalThis.fetch = plainFetch
    Date.now = steadyClock
    for (const k of ['window', 'document']) { if (before[k] === undefined) delete globalThis[k]; else globalThis[k] = before[k] }
    if (before.navigator === undefined) delete globalThis.navigator
    if (before.act === undefined) delete globalThis.IS_REACT_ACT_ENVIRONMENT
    else globalThis.IS_REACT_ACT_ENVIRONMENT = before.act
  }
})

console.log('--- L. the words on screen ---')
const xw = await load('../src/components/xswapwords.ts')
await group('L', async () => {
  const APOS = '’'
  const modal = fileCode(UI.modal)
  const cut = (from, to) => modal.slice(modal.indexOf(from), to === undefined ? undefined : modal.indexOf(to))
  const formPart = cut('{step.kind === \'form\' && market.kind === \'ready\' && offered.length > 0 && (', '{step.kind === \'preparing\' && (')
  const reviewPart = cut('{step.kind === \'review\' && (', '{step.kind === \'broadcasting\' && (')
  const progressPart = cut('{step.kind === \'progress\' && (').replace(/\s+/g, ' ')
  const sentence = `Includes a ${cfg.XSWAP_FEE_BPS / 100}% Kailah fee, collected by the swap network.`
  check('L1 the fee sentence, word for word, once on the form and once on the review, with its figure built from the fee constant and written nowhere as a number; the review itemizes the fee under the same figure',
    sentence === 'Includes a 0.5% Kailah fee, collected by the swap network.' && modal.includes('const FEE_SENTENCE = `Includes a ${XSWAP_FEE_BPS / 100}% Kailah fee, collected by the swap network.`') &&
      formPart.length > 500 && reviewPart.length > 500 && count1(formPart, /\{FEE_SENTENCE\}/g) === 1 && count1(reviewPart, /\{FEE_SENTENCE\}/g) === 1 && count1(modal, /\{FEE_SENTENCE\}/g) === 2 &&
      /<dt>Kailah fee \(\{XSWAP_FEE_BPS \/ 100\}%\)<\/dt>/.test(reviewPart) && !/\b0\.5\s*%|\bhalf a percent\b/i.test(modal), sentence)
  const NOTICE = 'This swap goes through THORChain, a separate network that Kailah does not run. Your coins leave this wallet when you send. The network pays you on the other chain, usually within a few minutes. If it cannot finish, it returns your coins, less network fees. If the network stops, your coins can wait there until it starts again: in May 2026 it was robbed of about $10.7M and stopped for over five weeks.'
  const written = /const NOTICE =\s*'([^'\n]*)'/.exec(modal)?.[1]
  check('L2 the review\'s notice is the owner\'s paragraph, word for word and in one piece, shown once, on the review; it is the one place the screen names the swap network, and the swap\'s document quotes the same words',
    written === NOTICE && count1(modal, /\{NOTICE\}/g) === 1 && /<p className="text-secondary xswap-notice">\{NOTICE\}<\/p>/.test(reviewPart) && count1(modal, /THORChain/g) === 1 &&
      fileText('docs/cross-chain-swap.md').replace(/\s*\n\s*>\s*/g, ' ').includes(NOTICE), written === undefined ? 'no notice found' : `${written.length} characters`)

  // What a person reads. A record's or a quote's own field names (".vault",
  // ".memo", ".affiliate") are code, and comments are for whoever maintains
  // the file; everything else in these files can end up on screen. This
  // errs on the strict side: a field pulled out by name alone
  // ("const { vault } = record") trips it too, so write record.vault.
  const TECH = /\b(?:memos?|vaults?|affiliates?|instructions?)\b/i
  const shown = (f) => fileCode(f).replace(/\.(?:memo|vault|affiliate)\b/g, '')
  const PREPARE_ERROR = 'src/components/PrepareError.tsx'
  const screens = [...Object.values(UI), PREPARE_ERROR]
  const techy = screens.filter((f) => fileText(f) === '' || TECH.test(shown(f)))
  const STATES = ['sent', 'seen', 'swapping', 'paying', 'paid', 'refunded', 'part', 'none', 'lost']
  const lines = []
  for (const from of ['btc', 'doge', 'ltc']) {
    for (const a of cfg.XSWAP_ASSETS) {
      for (const state of STATES) {
        const r = { from, to: a.id, state, ts: 0 }
        lines.push(xw.xswapRowTitle(r), xw.xswapStatusLine(r), xw.xswapStatusLine({ ...r, final: true }), xw.xswapHeading(r), xw.xswapLateTitle(r), xw.xswapStaleNote(r), xw.xswapPaidToLabel(state), xw.xswapReturnLabel(state), xw.xswapReturnNote(state), ...xw.xswapSteps(r).map((s) => s.label))
        if (xw.xswapCloseLine !== undefined) lines.push(xw.xswapCloseLine(r), xw.xswapCloseLine({ ...r, final: true }))
      }
    }
  }
  lines.push(xw.xswapLateNote('Bitcoin', {}), xw.xswapLateNote('Bitcoin', { final: true }), xw.xswapOldNote(), xw.xswapIncomingTitle('refund'), xw.xswapIncomingTitle('payout'), xw.inFlightName({ to: VEC.btc, swap: true }, 'a minute ago'))
  const unplain = lines.filter((s) => typeof s !== 'string' || s === '' || TECH.test(s) || JARGON.test(s))
  check(`L3 no screen of the swap says "memo", "vault", "affiliate" or "instruction": not in what the ${screens.length} files hold to show (the swap's own eleven and the prepare-error step it shares with the send forms), and not in any title, status line, label or note the words module can produce (${lines.length} read, for every state, every coin and every coin sent)`,
    screens.length === 12 && techy.length === 0 && lines.length > 2800 && unplain.length === 0 && TECH.test('the swap\'s memo') && TECH.test('Instruction'), [...techy, ...unplain.slice(0, 3)].join(' | '))

  const rec = (state, to = 'ltc', from = 'btc') => ({ from, to, state })
  const TITLE = { sent: 'Swapping to LTC', seen: 'Swapping to LTC', swapping: 'Swapping to LTC', paying: 'Swapping to LTC', paid: 'Swapped to LTC', refunded: 'Swap returned', part: 'Swapped in part', none: 'Swap not paid out', lost: 'Swap not found' }
  const LINE = {
    sent: 'Sent. Waiting for the swap network to see it.',
    seen: 'Seen by the swap network. Waiting for confirmations.',
    swapping: 'Swapping.',
    // names no coin: the same state covers a return on its way, and "sending your LTC" would be false of one
    paying: 'The swap network is paying out.',
    paid: 'Paid to your Litecoin address.',
    refunded: `The swap network couldn${APOS}t finish and returned your BTC, less its fee.`,
    part: 'Part was paid in LTC; the rest of your BTC was returned.',
    none: `The swap network finished without paying out. This happens when the amount doesn${APOS}t cover its fees.`,
    lost: `The wallet couldn${APOS}t find this swap on the network. It most likely never went out, and the wallet keeps checking.`,
  }
  const offTitle = STATES.filter((s) => xw.xswapRowTitle(rec(s)) !== TITLE[s])
  const offLine = STATES.filter((s) => xw.xswapStatusLine(rec(s)) !== LINE[s])
  check('L4 every state\'s row title and status line, as written: the coin by its ticker in a title, the network by its name in "Paid to your … address", the coin sent in a return',
    offTitle.length === 0 && offLine.length === 0 && xw.xswapRowTitle(rec('sent', 'base-usdc')) === 'Swapping to USDC' && xw.xswapStatusLine(rec('paid', 'base-usdc')) === 'Paid to your Base address.' &&
      xw.xswapStatusLine(rec('paid', 'tron-usdt')) === 'Paid to your TRON address.' && xw.xswapStatusLine(rec('paid', 'bnb')) === 'Paid to your BNB Chain address.' &&
      xw.xswapStatusLine(rec('refunded', 'btc', 'doge')) === `The swap network couldn${APOS}t finish and returned your DOGE, less its fee.` && xw.xswapHeading(rec('sent')) === 'Swap to Litecoin' && xw.xswapHeading(rec('paid', 'tron-usdt')) === 'Swap to USDT on TRON',
    [...offTitle.map((s) => `title of ${s}`), ...offLine.map((s) => `line of ${s}`)].join(', '))
  // A swap the wallet could not find. The signed payment stays valid for as
  // long as its coins are unspent, so "it was never sent" can't be known from
  // here, and the status check goes on asking until a later check confirms
  // it (the record is then final). None of these may come back as a fact.
  const FALSE_NOW = /nothing left your wallet|never reached|stopped following|can.t move again|not sent|gave up/i
  const lostFinal = { ...rec('lost'), final: true }
  const NOTE = `More than half an hour after this swap was sent, neither the swap network nor the wallet${APOS}s Bitcoin data service had seen it, so the wallet marked it as not found. The payment is in your history all the same, so it may have gone through since.`
  const lostWords = [xw.xswapRowTitle(rec('lost')), xw.xswapStatusLine(rec('lost')), xw.xswapStatusLine(lostFinal), ...xw.xswapSteps(rec('lost')).map((x) => x.label), xw.xswapLateTitle(rec('lost')), xw.xswapLateNote('Bitcoin', {}), xw.xswapLateNote('Bitcoin', { final: true })]
  check('L4a a swap the wallet could not find is never called "not sent", and "nothing left your wallet" is never stated as a fact: its title is "Swap not found", its one step "Not found", and its status line says the wallet couldn\'t find it on the network, that it most likely never went out, and that the wallet keeps checking. Only for a swap a later check confirmed and no longer asks about does the line say that instead of "keeps checking"; that mark changes no other state\'s words. No word of the old claims is left in the words module or on the swap screen',
    xw.xswapRowTitle(rec('lost')) === 'Swap not found' && big(xw.xswapSteps(rec('lost'))) === big([{ label: 'Not found', mark: 'ended' }]) &&
      xw.xswapStatusLine(lostFinal) === `The wallet couldn${APOS}t find this swap on the network, and a later check found the same. It most likely never went out.` &&
      /keeps checking\.$/.test(xw.xswapStatusLine(rec('lost'))) && !/keeps checking/.test(xw.xswapStatusLine(lostFinal)) && STATES.filter((x) => x !== 'lost').every((x) => xw.xswapStatusLine({ ...rec(x), final: true }) === LINE[x]) &&
      lostWords.every((w) => typeof w === 'string' && !FALSE_NOW.test(w)) && !FALSE_NOW.test(fileCode(UI.words)) && !FALSE_NOW.test(modal) && !FALSE_NOW.test(fileCode(UI.status)), lostWords.filter((w) => FALSE_NOW.test(String(w))).join(' | '))
  const row = fileCode(UI.row)
  const detail = fileCode(UI.detail)
  check('L4b a swap the wallet could not find whose payment is in the history all the same claims neither way: its row reads "Swap to …", and its detail shows a note with the tracker in place of the status display. The note says what the wallet saw, that the payment may have gone through since, and that the wallet keeps checking; of a swap it no longer asks about, that it doesn\'t',
    STATES.every((x) => xw.xswapLate({ state: x }) === (x === 'lost')) && xw.xswapLateTitle(rec('lost')) === 'Swap to LTC' &&
      xw.xswapLateNote('Bitcoin', {}) === `${NOTE} The wallet keeps checking, and the swap network${APOS}s tracker shows where it stands.` &&
      xw.xswapLateNote('Bitcoin', { final: true }) === `${NOTE} The wallet no longer checks this swap: the swap network${APOS}s tracker shows what became of it.` && xw.xswapLateNote('Dogecoin', {}).includes(`the wallet${APOS}s Dogecoin data service`) &&
      /\? xswapLate\(swap\)\s*\? xswapLateTitle\(swap\)\s*: xswapRowTitle\(swap\)/.test(row) && /\(xswapLate\(swap\) \? \(\s*<div className="chain-note" role="status">\s*<span>\{xswapLateNote\(chain\.name, swap\)\}<\/span>\s*<a\s+className="btn btn-ghost btn-small"\s+href=\{xswapTracker\(swap\.txid\)\}/.test(detail) && /\) : \(\s*<XSwapStatus record=\{swap\} \/>\s*\)\)\}/.test(detail))
  const DAY = 24 * 60 * MINUTE
  const status = fileCode(UI.status)
  const id64 = 'ab'.repeat(32)
  const UNFINISHED = ['sent', 'seen', 'swapping', 'paying']
  const ENDED = ['paid', 'refunded', 'part', 'none', 'lost']
  const CANT_TELL = `This is taking much longer than usual, and the wallet can${APOS}t tell why. The swap network${APOS}s tracker shows where the swap stands. The wallet keeps checking.`
  const STALE = {
    sent: `This is taking much longer than usual. The swap network hasn${APOS}t reported this payment yet: it may still be waiting to confirm, or the swap network may have paused. The wallet keeps checking.`,
    seen: CANT_TELL,
    swapping: 'This is taking much longer than usual. The swap network may have paused. Your coins wait there until it carries on, and the wallet keeps checking.',
    paying: CANT_TELL,
  }
  check('L5 an unfinished swap more than 24 hours old says so, by where it stands. "Your coins wait there until it carries on" is said of one state only, the one it is known to be true of: the swap network holds the coins and hasn\'t swapped them. Of a payment it has only noticed, or says it is paying out (which is also all the record says of a payout the wallet couldn\'t match to this swap), the wallet says it can\'t tell why and points at the tracker; of one not reported at all, that it may still be waiting to confirm. The note comes with the swap network\'s public tracker, a link a person opens, the id in capitals',
    UNFINISHED.every((x) => xw.xswapStale({ state: x, ts: clock - DAY - 1 }, clock) && !xw.xswapStale({ state: x, ts: clock - DAY }, clock)) && ENDED.every((x) => !xw.xswapStale({ state: x, ts: clock - 40 * DAY }, clock)) &&
      UNFINISHED.every((x) => xw.xswapStaleNote({ state: x }) === STALE[x]) && UNFINISHED.filter((x) => /wait there/.test(xw.xswapStaleNote({ state: x }))).join() === 'swapping' && UNFINISHED.filter((x) => /tracker/.test(xw.xswapStaleNote({ state: x }))).join() === 'seen,paying' &&
      xw.xswapTracker(id64) === `https://thorchain.net/tx/${id64.toUpperCase()}` && /const stale = xswapStale\(record, now \?\? Date\.now\(\)\)/.test(status) &&
      /\{stale && \(\s*<div className="chain-note" role="status">\s*<span>\{old \? xswapOldNote\(\) : xswapStaleNote\(record\)\}<\/span>\s*<a\s+className="btn btn-ghost btn-small"\s+href=\{xswapTracker\(record\.txid\)\}\s+target="_blank"\s+rel="noopener noreferrer"\s*>/.test(status),
    UNFINISHED.filter((x) => xw.xswapStaleNote({ state: x }) !== STALE[x]).join())
  // The month-old note, and both notes as the status display itself renders
  // them (to text, on the server: no page, no effects, nothing asked).
  const { createElement: h } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { default: XSwapStatus } = await import('../src/components/XSwapStatus.tsx')
  const MONTH = 30 * DAY
  const OLD = `The wallet now checks this swap only when you unlock it. The swap network${APOS}s tracker shows where it stands.`
  const statusOfRow = (state, age) => renderToStaticMarkup(h(XSwapStatus, { record: rowOf({ txid: id64, state, ts: clock - age }), now: clock }))
  const link = `href="https://thorchain.net/tx/${id64.toUpperCase()}"`
  const says = (html) => `${html.includes(OLD) ? 'old' : ''}${Object.values(STALE).some((n) => html.includes(n)) ? 'slow' : ''}${html.includes(link) ? '+link' : ''}`
  const shownAs = { fresh: says(statusOfRow('paying', HOUR)), day: says(statusOfRow('paying', DAY + 1)), almost: says(statusOfRow('paying', MONTH - 1)), month: says(statusOfRow('paying', MONTH)), year: says(statusOfRow('sent', 365 * DAY)), paid: says(statusOfRow('paid', 400 * DAY)), lost: says(statusOfRow('lost', 400 * DAY)) }
  check('L5b a swap still unfinished 30 days on is asked about only at an unlock, and its status says exactly that, with the tracker link, IN PLACE of the day-old note (which ends "the wallet keeps checking"): the status display, rendered, shows the day-old note from a day to a moment short of 30 days, the month-old one from 30 days on, one of the two at most, and neither for a swap that has ended',
    xw.xswapOldNote() === OLD && xw.XSWAP_OLD_MS === MONTH && UNFINISHED.every((x) => xw.xswapOld({ state: x, ts: clock - MONTH }, clock) && !xw.xswapOld({ state: x, ts: clock - MONTH + 1 }, clock)) && ENDED.every((x) => !xw.xswapOld({ state: x, ts: clock - 400 * DAY }, clock)) &&
      big(shownAs) === big({ fresh: '', day: 'slow+link', almost: 'slow+link', month: 'old+link', year: 'old+link', paid: '', lost: '' }) && statusOfRow('paying', DAY + 1).includes(CANT_TELL) && statusOfRow('swapping', DAY + 1).includes(STALE.swapping) &&
      /const old = xswapOld\(record, now \?\? Date\.now\(\)\)/.test(status), big(shownAs))
  // The screen may not import the module that paces the checks, so its 30
  // days are its own figure. They are held to the status check's here: a row
  // is recorded at each age and the check itself is asked when to come back.
  const paceAt = async (age) => {
    await fresh()
    const r = rowOf({ txid: txidOf(`l5c at ${age}`), ts: clock - age, state: 'swapping' })
    xlog.recordXSwap(r, sec.storeSession())
    world.statuses[r.txid] = stageOf(r, 'swapping')
    const round = await poll()
    return { next: quietRound(round) ? round.next : 'the round stopped', note: xw.xswapOld(r, clock) }
  }
  const paces = { short: await paceAt(MONTH - MINUTE), month: await paceAt(MONTH), more: await paceAt(MONTH + DAY) }
  check('L5c "only when you unlock it" is true whenever it shows: the age from which the note appears is the age from which the status check asks about a swap once per unlock and names no time to come back. A minute short of it the check still names a time (six hours), and the note is not shown',
    big(paces) === big({ short: { next: 6 * HOUR, note: false }, month: { next: null, note: true }, more: { next: null, note: true } }), big(paces))
  const hooks = fileCode(UI.hooks)
  check('L6 what the swap network returned or paid out on a Bitcoin-style chain is titled "Swap returned" or "From your swap", by the id its record holds, compared without regard to capitals; a payout on any other kind of network is never matched that way',
    xw.xswapIncomingTitle('refund') === 'Swap returned' && xw.xswapIncomingTitle('payout') === 'From your swap' && /const id = txid\.toLowerCase\(\)/.test(hooks) &&
      /if \(record\.from === chainId && record\.refundId !== undefined && record\.refundId\.toLowerCase\(\) === id\) \{/.test(hooks) && /if \(record\.outId === undefined \|\| record\.outId\.toLowerCase\(\) !== id\) continue/.test(hooks) &&
      /if \(to !== undefined && to\.kind === 'utxo' && to\.network === chainId\) return \{ record, kind: 'payout' as const \}/.test(hooks))
  const copies = (s) => [...s.matchAll(/<CopyButton\s+text=\{([^}]*)\}/g)].map((m) => m[1]).join()
  check('L7 the address a swap paid is the swap network\'s, of the hour: a transaction\'s details show it short, as "the swap network\'s address", with no copy button and no name (a plain payment to it would be lost); the swap screen never shows it at all, and offers nothing to copy but the swap\'s transaction id',
    /<dt>Sent to<\/dt>\s*<dd className="review-to">\s*<span>the swap network&rsquo;s address<\/span>\s*<span className="mono text-tertiary">\{shortAddress\(swap\.vault\)\}<\/span>\s*<\/dd>/.test(detail) && count1(detail, /swap\.vault/g) === 1 && copies(detail) === 'tx.counterparty,tx.txid' &&
      !/built\.toAddress|\.vault\b|shortAddress/.test(modal) && copies(modal) === 'step.txid' && copies(status) === 'id' && !/vault|toAddress|refundAddress|counterparty/.test(status), `${copies(detail)} | ${copies(modal)} | ${copies(status)}`)
  // The history export, run: a swap's payment, an ordinary send, and a row that arrived under the swap's id.
  const { txsToCsv } = await import('../src/lib/csvexport.ts')
  await fresh()
  const exported = rowOf({ txid: txidOf('l7b a swap') })
  xlog.recordXSwap(exported, sec.storeSession())
  const when = 1765238400
  const paidOut = { txid: exported.txid, direction: 'out', amount: -401430n, fee: 1430n, time: when, height: 900000, confirmations: 3, pending: false, counterparty: VAULT_OF.btc, bumpable: false }
  const ordinary = { ...paidOut, txid: txidOf('l7b an ordinary send'), counterparty: stranger(BTC, 7) }
  const cameIn = { ...paidOut, direction: 'in', amount: 395000n, fee: null, counterparty: deriveAt(BTC, 0, 1).address }
  const csvLines = txsToCsv(BTC, [paidOut, ordinary, cameIn]).split('\n')
  const cells = csvLines.slice(1).map((l) => l.split(','))
  const iso = new Date(when * 1000).toISOString()
  check('L7b the history export types a swap\'s payment "swap", by the wallet\'s own record of it, and names what it was a swap to as its counterparty, never the swap network\'s address (an address copied from the file and paid plainly would carry no note for the swap network); an ordinary send stays "out" with its address, and a row that arrived under the swap\'s id stays "in" with its own',
    csvLines.length === 4 && big(cells[0]) === big([iso, 'swap', '-0.0040143', '0.0000143', 'THORChain swap to Litecoin', exported.txid, '3']) &&
      big(cells[1]) === big([iso, 'out', '-0.0040143', '0.0000143', ordinary.counterparty, ordinary.txid, '3']) && big(cells[2]) === big([iso, 'in', '0.00395', '', cameIn.counterparty, exported.txid, '3']) &&
      !csvLines.some((l) => l.includes(VAULT_OF.btc)) && asset('ltc').name === 'Litecoin',
    big(cells.map((c) => c.slice(1, 5))))
  check('L8 where the user decides, both of the wallet\'s own addresses are in full: on the review the address the swap pays ("your own address") and the one the coins return to, and the least to receive exactly as written into the swap; a transaction\'s details show the same two in full. The review says change returns to the address it was sent from, and never the send form\'s line about a fresh address',
    /<span>\{step\.prepared\.to\.name\} · your own address<\/span>\s*<span className="mono review-addr">\{step\.prepared\.toAddress\}<\/span>/.test(reviewPart) && /<span>Your \{chain\.ticker\} returns to<\/span>\s*<span className="mono review-addr">\{step\.prepared\.built\.refundAddress\}<\/span>/.test(reviewPart) &&
      /<dt>You receive at least<\/dt>\s*<dd className="review-to">\s*<span className="tnum">\s*\{units8\(step\.prepared\.minimum\)\} \{step\.prepared\.to\.symbol\}\s*<\/span>/.test(reviewPart) && /less the swap network&rsquo;s fee for sending it back: about\{' '\}\s*\{fmt\(step\.prepared\.refundCost\)\} now, more if fees rise first\./.test(reviewPart) &&
      /<span className="mono review-addr">\{swap\.toAddress\}<\/span>/.test(detail) && /<span className="mono review-addr">\{swap\.refundAddress\}<\/span>/.test(detail) &&
      /returns to the address it was sent\s+from/.test(reviewPart) && !/fresh(?:ly made)? (?:change )?address|new change address|next unused/i.test(modal))
  check('L8b beside "at least", the form and the review both say what happens short of it: the swap network returns the coins, less its fee. A swap is one piece, all or nothing, so neither says anything of parts. The figure shown is the least that can arrive (`minimum`); the higher figure the swap carries as its limit is shown nowhere, on the swap screen or in a transaction\'s details',
    /<dt>You receive at least<\/dt>\s*<dd className="review-to">\s*<span className="tnum">\s*\{units8\(step\.prepared\.minimum\)\} \{step\.prepared\.to\.symbol\}\s*<\/span>\s*<span className="text-tertiary">\s*If the swap network can&rsquo;t reach that figure, it returns your \{chain\.ticker\}, less its fee\.\s*<\/span>\s*<\/dd>/.test(reviewPart) &&
      /At least \{units8\(verdict\.minimum\)\} \{verdict\.to\.symbol\}\. If the swap network can&rsquo;t reach that,\s+it returns your \{chain\.ticker\}, less its fee\./.test(formPart) && !/or the swap is undone/.test(modal) &&
      !/\bparts?\b|\bpieces?\b|\bthe rest\b/i.test(formPart + reviewPart) && !/\.limit\b/.test(modal) && !/\.limit\b/.test(detail) && /\{formatCoin\(swap\.minimum, 8\)\}/.test(detail))
  // Every figure on the form and the review, by the function that writes it out and the coin named beside it.
  // What the swap network states (what to expect, the least payout, Kailah's fee, its own fees) is in its
  // units, 1e8 to the coin whatever the coin, and is a figure of the coin swapped TO; what the wallet itself
  // spends (the amount, the miner fee, a refund's cost, the change) is the coin sent, in that coin's own units.
  const { formatCoin } = await import('../src/lib/format.ts')
  const figuresIn = (part) => [...part.matchAll(/\{(units8|fmt|usd|percent|formatCoin|formatUsd)\(((?:[^(){}]|\([^(){}]*\))*)\)\}(?:[^{<]*(?:<span className="balance-ticker">)?\{([\w.]+)\})?/g)].map((m) => ({ fn: m[1], arg: m[2].trim(), beside: m[3] }))
  const STATED = /\b(?:expected|minimum|affiliate|outbound|liquidity)\b/
  const OWN_SPEND = /^(?:available|confirming|step\.prepared\.built\.(?:amount|fee|change)|step\.prepared\.refundCost)$/
  const formFigures = figuresIn(formPart)
  const reviewFigures = figuresIn(reviewPart)
  const statedIn = (figs) => figs.filter((f) => STATED.test(f.arg))
  const misfit = (figs, symbol) => figs.filter((f) => (STATED.test(f.arg) ? !(f.fn === 'units8' && f.beside === symbol) : f.fn === 'units8' || (f.fn === 'fmt' ? !OWN_SPEND.test(f.arg) : f.fn === 'usd' ? !/UsdMicro$/.test(f.arg) : f.fn === 'formatUsd' ? f.arg !== 'usdHint' : f.fn !== 'percent')))
  const usdtOut = BigInt(F.quotes['BTC.BTC>TRON.USDT fee'].body.expected_amount_out)
  check('L8c every figure the swap network states is shown in its own units, 1e8 to the coin whatever the coin, beside the coin swapped to: on the form what to expect and the least payout; on the review those two, Kailah\'s fee and the network\'s fees. Every figure the wallet spends (the amount, the miner fee, a refund\'s cost, the change, what is available) is written in the coin sent, in that coin\'s own units, and nothing the network states is (a dollar quote read with TRON\'s 6 decimals would show 100 times too much); a dollar figure is the wallet\'s own price reading and nothing else',
    /const units8 = \(v: bigint\): string => formatCoin\(v, 8\)/.test(modal) && /const fmt = \(v: bigint\) => `\$\{formatCoin\(v, chain\.decimals\)\} \$\{chain\.ticker\}`/.test(modal) &&
      big(statedIn(formFigures).map((f) => f.arg)) === big(['quote.view.expected', 'verdict.minimum']) &&
      big(statedIn(reviewFigures).map((f) => f.arg)) === big(['step.prepared.minimum', 'step.prepared.expected', 'step.prepared.fees.affiliate', 'step.prepared.fees.outbound + step.prepared.fees.liquidity']) &&
      misfit(formFigures, 'verdict.to.symbol').length === 0 && misfit(reviewFigures, 'step.prepared.to.symbol').length === 0 &&
      big(reviewFigures.filter((f) => f.fn === 'fmt').map((f) => f.arg)) === big(['step.prepared.built.amount', 'step.prepared.built.fee', 'step.prepared.refundCost', 'step.prepared.built.change']) &&
      /≈ \{units8\(quote\.view\.expected\)\} <span className="balance-ticker">\{verdict\.to\.symbol\}<\/span>/.test(formPart) &&
      /<dt>Kailah fee \(\{XSWAP_FEE_BPS \/ 100\}%\)<\/dt>\s*<dd className="tnum">\s*\{units8\(step\.prepared\.fees\.affiliate\)\} \{step\.prepared\.to\.symbol\}\s*<\/dd>/.test(reviewPart) &&
      asset('tron-usdt').step === 100n && formatCoin(usdtOut, 8).startsWith('185.') && formatCoin(usdtOut, 6).startsWith('18581.'),
    big([...misfit(formFigures, 'verdict.to.symbol'), ...misfit(reviewFigures, 'step.prepared.to.symbol')]) + ` | form ${formFigures.length}, review ${reviewFigures.length} figures`)
  const bump = fileCode(UI.bump)
  const at = bump.indexOf('if (findXSwap(chain.id, tx.txid) !== undefined) {')
  const REFUSAL = `A swap can${APOS}t be sped up: the swap network follows this exact transaction.`
  check('L9 Speed up refuses a swap\'s payment in plain words, by the wallet\'s own record of it (read from storage first: another window may have sent the swap), before it scans or builds anything; and a transaction\'s details offer no Speed up for one',
    at > 0 && bump.slice(at, at + 300).includes(`message: '${REFUSAL}',`) && /setStep\(\{\s*kind: 'error',/.test(bump.slice(at, at + 160)) && /\}\)\s*return\s*\}/.test(bump.slice(at, at + 300)) && at < bump.indexOf('utxoUnseenBlock(') && at < bump.indexOf('scanAccount(account, client)') &&
      /await syncXSwaps\(\)\.catch\(\(\) => undefined\)\s*if \(cancelled\) return\s*$/.test(bump.slice(0, at)) && /\{tx\.bumpable && onBump && swap === undefined && \(/.test(detail), `${at}`)
  const namers = [UI.send, UI.bump, UI.modal].filter((f) => !/inFlightName\(p, agoText\(p\.ts\)\)/.test(fileCode(f)) || /p\.to\.slice\(/.test(fileCode(f)))
  check('L10 a message about a payment still on its way names a swap "swap from …" and never by the address it paid, on the send form, on Speed up and on the swap screen; an ordinary send keeps its first ten characters',
    xw.inFlightName({ to: VEC.btc, swap: true }, 'a minute ago') === 'swap from a minute ago' && xw.inFlightName({ to: VEC.btc }, 'a minute ago') === `send from a minute ago (to ${VEC.btc.slice(0, 10)}…)` && namers.length === 0, namers.join(', '))
  // The progress screen's last line, by where the swap stands (audit 2026-12-16, screens-2: "The swap carries on"
  // and "checking picks up when you unlock" showed under "Paid to your … address." and "… returned your DOGE").
  const CLOSE = {
    under: 'You can close this. The swap carries on, and Activity shows where it is. If the wallet locks, checking picks up when you unlock.',
    late: 'You can close this. If the swap turns up after all, Activity will show it.',
    noneFollowed: `You can close this. Activity keeps this swap${APOS}s record, and the wallet keeps checking it.`,
    ended: `You can close this. Activity keeps this swap${APOS}s record.`,
  }
  const closeOf = (state, final) => xw.xswapCloseLine?.({ state, ...(final && { final: true }) })
  const closeWant = (state, final) => (state === 'lost' ? CLOSE.late : UNFINISHED.includes(state) ? CLOSE.under : state === 'none' && !final ? CLOSE.noneFollowed : CLOSE.ended)
  const everyRow = STATES.flatMap((state) => [false, true].map((final) => ({ state, final })))
  const closeOff = everyRow.filter(({ state, final }) => closeOf(state, final) !== closeWant(state, final)).map(({ state, final }) => `${state}${final ? ' (final)' : ''}: ${closeOf(state, final)}`)
  // what each line claims, against what the status check does with the row (xswaplog.ts followedXSwaps)
  const untrue = everyRow.filter(({ state, final }) => {
    const line = closeOf(state, final) ?? ''
    const followed = !xlog.xswapFinished(state) || ((state === 'lost' || state === 'none') && !final)
    return (/carries on/.test(line) && xlog.xswapFinished(state)) || (/check/i.test(line) && !followed)
  }).map(({ state, final }) => `${state}${final ? ' (final)' : ''}`)
  check('L11 after sending, the screen shows where the swap stands from its record, read live, and its last line says it can be closed in words chosen by where the swap stands: "the swap carries on" and "checking picks up when you unlock" only while it is under way (or its record isn\'t read yet), never once it was paid, returned, part paid or not paid out; a swap the wallet could not find will show if it turns up; checking is promised only of a swap the status check still follows',
    /<p className="text-secondary">\{xswapCloseLine\(record\)\}<\/p>/.test(progressPart) && !/carries on|picks up/.test(progressPart) && closeOff.length === 0 && untrue.length === 0 && xw.xswapCloseLine?.(undefined) === CLOSE.under &&
      /<XSwapStatus record=\{record\} \/>/.test(progressPart) && /const record = useXSwap\(chain\.id, step\.kind === 'progress' \? step\.txid : ''\)/.test(modal) && /<button type="button" className="btn btn-primary" onClick=\{onClose\}> Done <\/button>/.test(progressPart),
    [...closeOff, ...untrue.map((x) => `untrue for ${x}`)].join(' | '))
  check('L12 the review names no figure of its own for how long it is good (part of its minute is spent preparing, so "60 seconds" was never true of it): it counts down the time really left, in whole seconds, says so when that has run out, and the form\'s note after an expired review says "less than a minute"',
    /<p className="text-tertiary tnum" role="timer">\s*This review is good for another \{Math\.ceil\(left \/ 1000\)\} s\.\s*<\/p>/.test(modal) && /<p className="text-tertiary">\{REVIEW_RAN_OUT\}<\/p>/.test(modal) &&
      /const REVIEW_RAN_OUT = 'This review has run out, because swap prices move\. Go back for a fresh quote\.'/.test(modal) &&
      /That review had run out: a review is good for less than a minute, because swap prices move\.\s+Nothing was sent\. Here is a fresh quote; check it and continue\./.test(formPart) && /A review runs out, because swap\s+prices move; the wallet then gets a fresh quote first\./.test(reviewPart) &&
      !/XSWAP_REVIEW_MAX_AGE_MS \/ 1000|\b60 seconds\b|\bone minute\b|good for \{Math\.round/.test(modal))
  // The step every send, swap and stake form shows when preparing stops,
  // rendered to text. The entry of the in-flight ledger says itself whether
  // it was a swap; the swap screen adds only its own word for the way on.
  const { default: PrepareError } = await import(`../${PREPARE_ERROR}`)
  const step = (props) => {
    const html = renderToStaticMarkup(h(PrepareError, { title: 'The form’s own title', message: 'What stopped it.', onBack() {}, ...props }))
    return `${/<strong>([^<]*)<\/strong>/.exec(html)?.[1]} [${[...html.matchAll(/<button[^>]*>(?:<svg[\s\S]*?<\/svg>)?([^<]*)<\/button>/g)].map((m) => m[1]).join(' | ')}]`
  }
  const swapEntry = { kind: 'utxo', chainId: 'btc', txid: txidOf('l13 a swap'), to: VAULT_OF.btc, ts: clock, account: 'seed', swap: true }
  const sendEntry = { kind: 'utxo', chainId: 'btc', txid: txidOf('l13 a send'), to: stranger(BTC, 13), ts: clock }
  const again = () => undefined
  const steps = {
    swapOnSwapScreen: step({ landed: swapEntry, onSendAgain: again, againLabel: 'Swap anyway' }),
    swapOnSendForm: step({ landed: swapEntry, onSendAgain: again }),
    send: step({ landed: sendEntry, onSendAgain: again }),
    sendNoSecondTry: step({ landed: sendEntry }),
    otherEngine: step({ landed: { kind: 'tron', chainId: 'tron', txid: txidOf('l13 tron'), to: VEC.tron, ts: clock }, onSendAgain: again }),
    nothingLanded: step({ onSendAgain: again, againLabel: 'Swap anyway' }),
  }
  check('L13 when an earlier swap "went through after all", the step that says so is headed "Your earlier swap went through", on the swap screen and on that coin\'s send form alike, and on the swap screen the way on reads "Swap anyway". An ordinary send keeps "Your earlier send went through" and "Send again anyway", a form that offers no second try keeps "OK, continue", and with nothing landed the form\'s own title and a lone Back show, whatever label was passed',
    big(steps) === big({
      swapOnSwapScreen: 'Your earlier swap went through [Back | Swap anyway]', swapOnSendForm: 'Your earlier swap went through [Back | Send again anyway]', send: 'Your earlier send went through [Back | Send again anyway]',
      sendNoSecondTry: 'Your earlier send went through [Back | OK, continue]', otherEngine: 'Your earlier send went through [Back | Send again anyway]', nothingLanded: 'The form’s own title [Back]',
    }) && /<PrepareError\s+title="Couldn’t prepare this swap"\s+message=\{step\.message\}\s+landed=\{step\.landed\}\s+onBack=\{backForFreshQuote\}\s+onSendAgain=\{handlePrepareAgain\}\s+againLabel="Swap anyway"\s*\/>/.test(modal), big(steps))
  check('L13c ...and two quick presses of its button go on once: the second, while the first was still being stored, prepared the same payment twice (review 2026-12-24)',
    /onClick=\{\(\) => \{\s*if \(answered\.current\) return\s*answered\.current = true\s[\s\S]{0,200}?void dismissLanded\(landed\)\s*\.then\(go, go\)\s*\.then\(\(\) => \{\s*answered\.current = false\s*\}\)/.test(fileCode(PREPARE_ERROR)) && fileCode(PREPARE_ERROR).match(/dismissLanded\(/g).length === 1)
  // What going on does, in the notice's last sentence (audit 2026-12-16, screens-7): "Sending again would pay a
  // second time" is true of a send form after a send, and of nothing else these two screens show.
  const LANDED = 'went through after all, although its broadcast reported an error.'
  const sendWhat = `Your send from 4 minutes ago (to ${sendEntry.to.slice(0, 10)}…) on Bitcoin`
  const swapWhat = 'Your swap from 4 minutes ago on Bitcoin'
  const noticeOf = (entry, what, form) => new pendingLib.EarlierSendLanded(entry, what, xw.landedAfter?.(entry, form)).message
  const notices = {
    'swap screen, a send landed': noticeOf(sendEntry, sendWhat, 'swap'),
    'swap screen, a swap landed': noticeOf(swapEntry, swapWhat, 'swap'),
    'send form, a swap landed': noticeOf(swapEntry, swapWhat, 'send'),
    'send form, a send landed': noticeOf(sendEntry, sendWhat, 'send'),
  }
  const noticeWant = {
    'swap screen, a send landed': `${sendWhat} ${LANDED} A swap doesn${APOS}t repeat that payment; go on only if you still want to swap.`,
    'swap screen, a swap landed': `${swapWhat} ${LANDED} Swapping again makes a second swap; only do that if you mean to.`,
    'send form, a swap landed': `${swapWhat} ${LANDED} A new send doesn${APOS}t repeat that swap; go on only if you mean to make this payment.`,
    'send form, a send landed': `${sendWhat} ${LANDED} Sending again would pay a second time — only do that if you mean to make another payment.`,
  }
  const sendCode = fileCode(UI.send)
  const noticeOff = Object.keys(noticeWant).filter((k) => notices[k] !== noticeWant[k]).map((k) => `${k}: ${notices[k]}`)
  check('L13b ...and the notice\'s last sentence says what going on does there: on the swap screen a landed send is not repeated by a swap, and after a landed swap a second swap is a second swap; on a send form a landed swap is not repeated by a new send; only a send form after a send keeps "Sending again would pay a second time". Both screens take the sentence from landedAfter, by the entry that landed',
    noticeOff.length === 0 && /throw new EarlierSendLanded\(p, `Your \$\{name\} on \$\{chain\.name\}`, landedAfter\(p, 'swap'\)\)/.test(modal) && count1(modal, /new EarlierSendLanded\(/g) === 1 &&
      /throw new EarlierSendLanded\(p, `Your \$\{earlier\} on \$\{chain\.name\}`, landedAfter\(p, 'send'\)\)/.test(sendCode) && count1(sendCode, /new EarlierSendLanded\(/g) === 1,
    noticeOff.join(' | '))

  // Why a coin is not listed, run: the swap module's own list of coins over this suite's network, and the
  // screen's leftOut, handed what the dashboard hands it (K4b). The wallet's own addresses as the dashboard
  // builds them: the Bitcoin-style ones from the seed accounts, the others only once their engine has loaded,
  // and only on networks shown.
  const { leftOut, listOutdated } = await import('../src/components/XSwapModal.tsx')
  const { REAL_NETWORKS: ALL_SHOWN } = await import('../src/lib/netprefs.ts')
  const dashOwn = (shownNets, engines) => {
    const own = {}
    for (const id of ['btc', 'ltc', 'doge']) if (shownNets.includes(id)) own[id] = VEC[id]
    if (engines.evm === 'loaded') for (const id of ['base', 'ethereum', 'arbitrum', 'bnb']) if (shownNets.includes(id)) own[id] = VEC.evm
    if (engines.sol === 'loaded' && shownNets.includes('sol')) own.sol = SOL_ADDR
    if (engines.tron === 'loaded' && shownNets.includes('tron')) own.tron = VEC.tron
    return own
  }
  // `askedWhile`: where the engines stood when the list was asked for, if not where they stand now
  const linesFor = async (from, shownNets, engines, askedWhile = engines) => leftOut(await xs.xswapMarket(from, dashOwn(shownNets, askedWhile), FEE), shownNets, engines, dashOwn(shownNets, engines))
  await fresh()
  const LOADING = { evm: 'loading', sol: 'loading', tron: 'loading' }
  const LOADED = { evm: 'loaded', sol: 'loaded', tron: 'loaded' }
  const EIGHT = 'ETH on Ethereum, USDC on Ethereum, ETH on Base, USDC on Base, BNB on BNB Chain, SOL on Solana, TRX on TRON, USDT on TRON'
  const PAUSED = 'Not available right now: ETH on Ethereum, USDC on Ethereum, ETH on Base, USDC on Base. The swap network has paused them for now.'
  // the wallet's own lines for a coin with no address, for coins on ONE network and on several (review 3)
  const NO_ADDRESS = {
    loading: ['The wallet is still loading that network.', 'The wallet is still loading their networks.'],
    failed: ["The wallet couldn't load that network. Reload the page.", "The wallet couldn't load their networks. Reload the page."],
    hidden: ['That network is hidden in Settings, under Networks shown; show it there to swap to its coins.', 'Their networks are hidden in Settings, under Networks shown; show them there to swap to their coins.'],
  }
  const noSol = ALL_SHOWN.filter((id) => id !== 'sol')
  const cases = {
    loading: [ALL_SHOWN, await linesFor('btc', ALL_SHOWN, LOADING)],
    failed: [ALL_SHOWN, await linesFor('btc', ALL_SHOWN, { evm: 'failed', sol: 'failed', tron: 'failed' })],
    solLoadingTronFailed: [ALL_SHOWN, await linesFor('btc', ALL_SHOWN, { evm: 'loaded', sol: 'loading', tron: 'failed' })],
    loaded: [ALL_SHOWN, await linesFor('btc', ALL_SHOWN, LOADED)],
    askedBeforeLoaded: [ALL_SHOWN, await linesFor('btc', ALL_SHOWN, LOADED, LOADING)],
    solHidden: [noSol, await linesFor('btc', noSol, { evm: 'loaded', sol: 'loading', tron: 'failed' })],
    fromDogeFewShown: [['btc', 'doge', 'sol'], await linesFor('doge', ['btc', 'doge', 'sol'], LOADING)],
  }
  const want = {
    loading: [`Not listed: ${EIGHT}. ${NO_ADDRESS.loading[1]}`],
    failed: [`Not listed: ${EIGHT}. ${NO_ADDRESS.failed[1]}`],
    solLoadingTronFailed: [PAUSED, `Not listed: SOL on Solana. ${NO_ADDRESS.loading[0]}`, `Not listed: TRX on TRON, USDT on TRON. ${NO_ADDRESS.failed[0]}`],
    loaded: [PAUSED],
    askedBeforeLoaded: [],
    solHidden: [PAUSED, `Not listed: TRX on TRON, USDT on TRON. ${NO_ADDRESS.failed[0]}`, `Not listed: SOL on Solana. ${NO_ADDRESS.hidden[0]}`],
    fromDogeFewShown: [`Not listed: SOL on Solana. ${NO_ADDRESS.loading[0]}`, `Not listed: Litecoin, ETH on Ethereum, USDC on Ethereum, ETH on Base, USDC on Base, BNB on BNB Chain, TRX on TRON, USDT on TRON. ${NO_ADDRESS.hidden[1]}`],
  }
  // the line that sends the user to Settings only ever of coins on networks Settings hides, and of every one of them
  const byName = Object.fromEntries(cfg.XSWAP_ASSETS.map((a) => [a.name, a]))
  const HIDDEN_LINE = /(?:That network is|Their networks are) hidden in Settings, under Networks shown; /
  const settingsWrong = Object.entries(cases).flatMap(([label, [shownNets, lines]]) => lines.flatMap((l) => {
    const names = /^Not listed: (.*?)\. (?:The wallet|That network|Their networks) /.exec(l)?.[1].split(', ') ?? []
    const hidden = names.filter((n) => byName[n] !== undefined && !shownNets.includes(byName[n].network))
    return HIDDEN_LINE.test(l) === (names.length > 0 && hidden.length === names.length) && (HIDDEN_LINE.test(l) || hidden.length === 0) && !/Settings/.test(l.replace(HIDDEN_LINE, '')) ? [] : [`${label}: ${l}`]
  }))
  const sentToSettings = Object.values(cases).flatMap(([, lines]) => lines).filter((l) => HIDDEN_LINE.test(l)).length
  check('L14 a coin left out because the wallet holds no address on its network is said to be hidden in Settings only when Settings hides that network: with every network shown and the dashboard\'s other engines still loading (no address yet but Bitcoin-style ones), the form says the wallet is still loading them; after an engine failed to load, that it couldn\'t, and to reload the page; each beside what the swap network says of the others; a list asked for before the engines loaded says nothing of their coins once they have; and the line about Settings is said of the hidden networks\' coins alone',
    big(cases.loading[1]) === big(want.loading) && Object.keys(want).every((k) => big(cases[k][1]) === big(want[k])) && settingsWrong.length === 0 && sentToSettings === 2,
    `${Object.keys(want).filter((k) => big(cases[k][1]) !== big(want[k])).map((k) => `${k}: ${big(cases[k][1])}`).join(' | ')} ${settingsWrong.slice(0, 2).join(' | ')} | ${sentToSettings} lines about Settings`)

  // Review 3: these lines speak of networks, so they go by how many networks the coins are on (TRX and USDT
  // are one network); and a network hidden in Settings is said to be hidden there, under the heading that
  // shows it again. "This wallet isn't showing that network" was untrue while a Ledger card of that coin
  // still showed on the dashboard (Ledger accounts always show, and a swap pays none).
  const shownBut = (...ids) => ALL_SHOWN.filter((id) => !ids.includes(id))
  const BTC_BASE_SOL = ['btc', 'base', 'sol']
  const wording = {
    'Base\'s two coins, its engine loading': [BTC_BASE_SOL, await linesFor('btc', BTC_BASE_SOL, { evm: 'loading', sol: 'loaded', tron: 'loaded' })],
    'Base\'s two coins, its engine failed': [['btc', 'base'], await linesFor('btc', ['btc', 'base'], { evm: 'failed', sol: 'loaded', tron: 'loaded' })],
    'Ethereum and Base, their engine failed': [['btc', 'ethereum', 'base'], await linesFor('btc', ['btc', 'ethereum', 'base'], { evm: 'failed', sol: 'loaded', tron: 'loaded' })],
    'TRON hidden': [shownBut('tron'), await linesFor('btc', shownBut('tron'), LOADED)],
    'Solana and TRON hidden': [shownBut('sol', 'tron'), await linesFor('btc', shownBut('sol', 'tron'), LOADED)],
    'Litecoin hidden (a Ledger card of it may still show)': [shownBut('ltc'), await linesFor('btc', shownBut('ltc'), LOADED)],
  }
  const wordingWant = {
    'Base\'s two coins, its engine loading': [`Not listed: ETH on Base, USDC on Base. ${NO_ADDRESS.loading[0]}`, `Not listed: Litecoin, Dogecoin, ETH on Ethereum, USDC on Ethereum, BNB on BNB Chain, TRX on TRON, USDT on TRON. ${NO_ADDRESS.hidden[1]}`],
    'Base\'s two coins, its engine failed': [`Not listed: ETH on Base, USDC on Base. ${NO_ADDRESS.failed[0]}`, `Not listed: Litecoin, Dogecoin, ETH on Ethereum, USDC on Ethereum, BNB on BNB Chain, SOL on Solana, TRX on TRON, USDT on TRON. ${NO_ADDRESS.hidden[1]}`],
    'Ethereum and Base, their engine failed': [`Not listed: ETH on Ethereum, USDC on Ethereum, ETH on Base, USDC on Base. ${NO_ADDRESS.failed[1]}`, `Not listed: Litecoin, Dogecoin, BNB on BNB Chain, SOL on Solana, TRX on TRON, USDT on TRON. ${NO_ADDRESS.hidden[1]}`],
    'TRON hidden': [PAUSED, `Not listed: TRX on TRON, USDT on TRON. ${NO_ADDRESS.hidden[0]}`],
    'Solana and TRON hidden': [PAUSED, `Not listed: SOL on Solana, TRX on TRON, USDT on TRON. ${NO_ADDRESS.hidden[1]}`],
    'Litecoin hidden (a Ledger card of it may still show)': [PAUSED, `Not listed: Litecoin. ${NO_ADDRESS.hidden[0]}`],
  }
  // Every source, every set of networks shown (the eight with a coin to swap to), every state of the three
  // engines, the list asked for now or while they all loaded: the swap module's list over this suite's network,
  // asked once per source with every address, and a coin with no address now marked as the module marks it
  // (its first test: no address, no swap; the named cases above are the module's own list).
  const SWAP_NETS = [...new Set(cfg.XSWAP_ASSETS.map((a) => a.network))]
  const ENGINE_STATES = ['loaded', 'loading', 'failed']
  const ENGINE_OF = { ethereum: 'evm', base: 'evm', arbitrum: 'evm', bnb: 'evm', sol: 'sol', tron: 'tron' }
  const LINE_KIND = Object.fromEntries(Object.entries(NO_ADDRESS).flatMap(([kind, [one, several]]) => [[one, { kind, one: true }], [several, { kind, one: false }]]))
  const swept = { lists: 0, lines: 0, problems: [] }
  for (const from of ['btc', 'ltc', 'doge']) {
    const full = await xs.xswapMarket(from, dashOwn(ALL_SHOWN, LOADED), FEE)
    const marketFor = (own) => ({ ...full, offered: full.offered.map((o) => (own[cfg.xswapAsset(o.id).network] === undefined ? { id: o.id, reason: xs.XSWAP_WHY.notShown } : o)) })
    for (let bits = 0; bits < 1 << SWAP_NETS.length; bits++) {
      const shownNets = SWAP_NETS.filter((_n, i) => bits & (1 << i))
      for (const evm of ENGINE_STATES) for (const sol of ENGINE_STATES) for (const tron of ENGINE_STATES) for (const early of [false, true]) {
        const engines = { evm, sol, tron }
        const own = dashOwn(shownNets, engines)
        const market = marketFor(early ? dashOwn(shownNets, LOADING) : own)
        const lines = leftOut(market, shownNets, engines, own)
        swept.lists++
        swept.lines += lines.length
        const named = []
        const problem = (what) => swept.problems.length < 5 && swept.problems.push(`${from} [${shownNets.join()}] ${big(engines)}${early ? ' asked while loading' : ''}: ${what}`)
        for (const line of lines) {
          if (/isn['\u2019]t showing|Show a network/.test(line)) problem(`old words: ${line}`)
          const m = /^Not listed: (.*?)\. (.*)$/.exec(line)
          if (m === null) continue
          const coins = m[1].split(', ').map((n) => byName[n])
          const spoke = LINE_KIND[m[2]]
          if (spoke === undefined || coins.some((c) => c === undefined)) { problem(`a line that is none of the wallet's own: ${line}`); continue }
          named.push(...coins.map((c) => c.id))
          if (spoke.one !== (new Set(coins.map((c) => c.network)).size === 1)) problem(`"${m[2]}" of coins on ${new Set(coins.map((c) => c.network)).size} network(s)`)
          for (const c of coins) {
            const why = !shownNets.includes(c.network) ? 'hidden' : engines[ENGINE_OF[c.network]] === 'failed' ? 'failed' : own[c.network] === undefined ? 'loading' : 'an address it holds'
            if (why !== spoke.kind) problem(`${c.name} in a "${spoke.kind}" line, but its network is ${why === 'hidden' ? 'hidden in Settings' : why}`)
          }
        }
        const hiddenCoins = market.offered.filter((o) => o.reason !== undefined && !shownNets.includes(cfg.xswapAsset(o.id).network)).map((o) => o.id)
        const inHiddenLine = lines.filter((l) => HIDDEN_LINE.test(l)).flatMap((l) => /^Not listed: (.*?)\. /.exec(l)[1].split(', ').map((n) => byName[n]?.id))
        if (big(hiddenCoins) !== big(inHiddenLine)) problem(`the coins of hidden networks ${hiddenCoins.join()} but the line about Settings names ${inHiddenLine.join()}`)
        if (new Set(named).size !== named.length) problem(`a coin named twice: ${named.join()}`)
      }
    }
  }
  const settingsHeading = /<h3 className="settings-heading">Networks shown<\/h3>/.test(fileCode('src/components/SettingsModal.tsx'))
  check(`L14b the wallet's own lines for a coin with no address speak of networks: two coins on one network (ETH and USDC on Base; TRX and USDT on TRON) get "that network", coins on two or more get "their networks", whatever the reason; a network Settings hides is said to be "hidden in Settings, under Networks shown" (the heading Settings shows the networks under), never one "this wallet isn't showing", which a Ledger card of that coin made untrue. Over every source, set of networks shown and state of the engines (${swept.lists} lists, ${swept.lines} lines), each coin is named once, in the line its network's state calls for, in the number its networks call for, and every coin of a hidden network in the line about Settings`,
    Object.keys(wordingWant).every((k) => big(wording[k][1]) === big(wordingWant[k])) && swept.problems.length === 0 && swept.lists === 3 * 2 ** SWAP_NETS.length * 54 && SWAP_NETS.length === 8 && settingsHeading,
    `${Object.keys(wordingWant).filter((k) => big(wording[k][1]) !== big(wordingWant[k])).map((k) => `${k}: ${big(wording[k][1])}`).join(' | ')} | ${swept.problems.join(' | ')} | heading ${settingsHeading ? 'found' : 'missing'}`)

  // Review 3: the list asked for before an engine loaded leaves that engine's coins out (no address then).
  // Once the address arrives the list is asked for again, and the coins get no line meanwhile; if that
  // second ask fails, the old list must not stay on screen, or the coins are left out with no word and no
  // Try again. The screen itself isn't mounted here (K8's page is only enough for a component that renders
  // nothing), so its decision is run as the screen makes it, listOutdated over the module's own lists, and
  // the catch that makes it is read as text.
  const earlyAll = await xs.xswapMarket('btc', dashOwn(ALL_SHOWN, LOADING), FEE)
  const earlyFew = await xs.xswapMarket('btc', dashOwn(BTC_BASE_SOL, LOADING), FEE)
  const nowAll = await xs.xswapMarket('btc', dashOwn(ALL_SHOWN, LOADED), FEE)
  const hiddenMost = await xs.xswapMarket('btc', dashOwn(['btc', 'doge'], LOADED), FEE)
  const outdated = {
    'asked while the engines loaded; now loaded': [listOutdated(earlyAll, dashOwn(ALL_SHOWN, LOADED)), true],
    'asked while they loaded; only Solana loaded since': [listOutdated(earlyAll, dashOwn(ALL_SHOWN, { evm: 'loading', sol: 'loaded', tron: 'loading' })), true],
    'Bitcoin, Base and Solana shown, asked while they loaded; now loaded': [listOutdated(earlyFew, dashOwn(BTC_BASE_SOL, LOADED)), true],
    'asked while they loaded; still loading': [listOutdated(earlyAll, dashOwn(ALL_SHOWN, LOADING)), false],
    'asked while they loaded; failed since': [listOutdated(earlyAll, dashOwn(ALL_SHOWN, { evm: 'failed', sol: 'failed', tron: 'failed' })), false],
    'asked once loaded; a receive address moved since': [listOutdated(nowAll, { ...dashOwn(ALL_SHOWN, LOADED), btc: deriveAt(BTC, 0, 7).address, ltc: deriveAt(LTC, 0, 7).address }), false],
    'the other networks hidden in Settings': [listOutdated(hiddenMost, dashOwn(['btc', 'doge'], LOADED)), false],
  }
  // the coins it would have left out with no word, and that the list it is not kept for really left them out
  const silentlyLeft = leftOut(earlyAll, ALL_SHOWN, LOADED, dashOwn(ALL_SHOWN, LOADED))
  const nowOffered = nowAll.offered.filter((o) => o.reason === undefined).length - earlyAll.offered.filter((o) => o.reason === undefined).length
  const modalCode = fileCode(UI.modal)
  const effect = /xswapMarket\(from, ownRef\.current, FEE\)\s*\.then\(\(answer\) => \{\s*if \(alive\) setMarket\(\{ kind: 'ready', market: answer \}\)\s*\}\)\s*\.catch\(\(e: unknown\) => \{([\s\S]*?)\n {6}\}\)\n/.exec(modalCode)?.[1] ?? ''
  const retry = /const handleMarketRetry = \(\) => \{([\s\S]*?)\n {2}\}/.exec(modalCode)?.[1] ?? ''
  const pinned = {
    'the catch reads the addresses the wallet holds as it runs': /^\s*if \(!alive\) return\s*const own = ownRef\.current\s*setMarket\(\(prev\) =>\s*prev\.kind === 'ready' && !listOutdated\(prev\.market, own\) \? prev : \{ kind: 'error', message: errMessage\(e\) \},?\s*\)\s*$/.test(effect),
    'the error state offers Try again': /market\.kind === 'error' && \([\s\S]{0,400}?<button type="button" className="btn btn-secondary" onClick=\{handleMarketRetry\}>\s*Try again\s*<\/button>/.test(modalCode),
    'Try again asks again and keeps the coin and amount': /^\s*setMarket\(\{ kind: 'loading' \}\)\s*setMarketReload\(\(n\) => n \+ 1\)\s*$/.test(retry),
  }
  check('L14c a list asked for before an address arrived, whose second ask fails, is not kept on screen: the screen\'s test (listOutdated) says so of a list asked while the engines loaded once any of them has, with every network shown or a few, and not of one still loading, one whose engines failed, one whose only change is a receive address, or one whose other networks are hidden; and the market\'s catch keeps a list only when that test says no, reading the addresses as it runs, and otherwise shows the error, with Try again, which asks again and leaves the coin and the amount typed as they were',
    Object.values(outdated).every(([got, wanted]) => got === wanted) && Object.values(pinned).every(Boolean) && silentlyLeft.length === 0 && nowOffered >= 4,
    `${Object.entries(outdated).filter(([, [got, wanted]]) => got !== wanted).map(([k, [got]]) => `${k}: ${got}`).join(' | ')} | ${Object.entries(pinned).filter(([, ok]) => !ok).map(([k]) => `not found: ${k}`).join(' | ')} | the old list kept would say ${silentlyLeft.length} line(s) for ${nowOffered} coin(s) offered since`)

  // Settings states every Kailah fee in one place, each from the constant the swap itself charges.
  const settings = fileCode('src/components/SettingsModal.tsx')
  const feesPart = /<h3 className="settings-heading">Fees<\/h3>([\s\S]*?)<\/section>/.exec(settings)?.[1] ?? ''
  const { feePercent, SWAP_FEE_BPS: SOL_SWAP_BPS } = await import('../src/lib/fees.ts')
  check('L15 Settings states Kailah\'s fees in a section of their own: none on sending, receiving, staking or holding; each swap\'s rate from the constant that swap charges (fees.ts SWAP_FEE_BPS, xswapcfg.ts XSWAP_FEE_BPS), never a figure written out; the swap from Bitcoin, Dogecoin or Litecoin named only while swaps are on, its fee collected by the swap network',
    /Sending, receiving, staking and holding carry no Kailah fee\./.test(feesPart) &&
      /\{feePercent\(SWAP_FEE_BPS\)\} on a swap between SOL and USDC, paid in USDC/.test(feesPart) &&
      /\{xswapOn\(\) \? \(\s*<>\s*; \{feePercent\(XSWAP_FEE_BPS\)\} on a swap from Bitcoin, Dogecoin or Litecoin,\s*collected by THORChain, the swap network\s*<\/>\s*\) : null\}/.test(feesPart) &&
      count1(feesPart, /Bitcoin, Dogecoin or Litecoin/g) === 1 && !/\d\s*%/.test(feesPart) &&
      feePercent(cfg.XSWAP_FEE_BPS) === '0.5%' && feePercent(85) === '0.85%' && feePercent(100) === '1%' &&
      /import \{ feePercent, SWAP_FEE_BPS \} from '\.\.\/lib\/fees'/.test(settings) && /import \{ xswapOn, XSWAP_FEE_BPS \} from '\.\.\/lib\/xswapcfg'/.test(settings),
    feesPart ? `stated: ${feePercent(SOL_SWAP_BPS)} between SOL and USDC, ${feePercent(cfg.XSWAP_FEE_BPS)} from Bitcoin, Dogecoin or Litecoin (swaps on: ${cfg.xswapOn()})` : 'no Fees section in Settings')

  // What the screen calls a share of the swap. The quote's fees (Kailah's and the swap network's) are one figure;
  // the coin's own network fee is paid on top, out of what is sent, up to 5% of it, and the form doesn't know it
  // yet (audit 2026-12-16, screens-1: "Total cost about 2.1%" sat beside a 4.3% miner fee). The rate warning
  // compares the quote with what is sent, and neither side holds the network fee.
  const warningCode = /const rateWarning = \(([\s\S]*?)\n {2}\)\n/.exec(modal)?.[1] ?? ''
  const pricesCode = /export function checkPrices\(([\s\S]*?)\n\}\n/.exec(fileCode('src/lib/xswap.ts'))?.[1] ?? ''
  check('L16 no figure on the swap screen is called a total while it leaves out the coin\'s own network fee: the form gives the quote\'s fees as "Swap fees about …%" and says that the network fee comes on top and the review shows it; the review\'s row is "Swap fees" (the Kailah fee and the swap network fees), under its own row for the network fee; and the rate warning, whose figures hold no network fee on either side, says "after the swap network\'s fees and Kailah\'s", never "after every fee"',
    !/\btotal\b/i.test(formPart + reviewPart) && formPart.length > 500 && reviewPart.length > 500 &&
      /Swap fees about \{percent\(verdict\.costBps\)\}%\. \{FEE_SENTENCE\} The \{chain\.name\} network fee comes on\s+top; the review shows it\./.test(formPart) &&
      /<dt>\{chain\.name\} network fee<\/dt>[\s\S]*?<dt>Swap fees<\/dt>\s*<dd className="tnum">\s*\{percent\(step\.prepared\.costBps\)\}%\s*<span className="text-tertiary"> · the Kailah fee and the swap network fees<\/span>/.test(reviewPart) &&
      warningCode.length > 300 && !/every fee/i.test(warningCode) && /after the swap network&rsquo;s fees and Kailah&rsquo;s\./.test(warningCode) &&
      /const sent = amount \* inPrice\n/.test(pricesCode) && /gapBps: Number\(\(\(sent - likely\) \* 10_000n\) \/ sent\)/.test(pricesCode),
    `total in the form or review: ${/\btotal\b/i.test(formPart + reviewPart)} | warning ${warningCode.length} characters, "every fee": ${/every fee/i.test(warningCode)} | checkPrices ${pricesCode.length} characters`)

  // A quote that failed is asked again on the refresh's beat (audit 2026-12-16, screens-4): the beat ran only while
  // a quote showed, so after an error nothing asked again until an edit, with Continue off and no word of a way on.
  // The screen isn't mounted here (see L14c), so its two effects are read as text.
  const beat = /const hasQuote = quote !== null\s*const hasQuoteError = quoteError !== null\s*useEffect\(\(\) => \{\s*if \(step\.kind !== 'form' \|\| \(!hasQuote && !hasQuoteError\)\) return\s*const timer = window\.setInterval\(\(\) => \{\s*if \(document\.visibilityState === 'visible'\) setRefreshTick\(\(n\) => n \+ 1\)\s*\}, QUOTE_REFRESH_MS\)\s*return \(\) => window\.clearInterval\(timer\)\s*\}, \[step\.kind, hasQuote, hasQuoteError\]\)/.test(modal)
  const quoteEffect = /const seq = \+\+quoteSeqRef\.current([\s\S]*?)\}, \[amountStr, to\?\.id, from, requote, refreshTick, overAvailable\]\)/.exec(modal)?.[1] ?? ''
  const asksAgain = {
    'a beat with the same coin and amount is a refresh': /const key = `\$\{amountStr\}\|\$\{to\?\.id \?\? ''\}\|\$\{requote\}\|\$\{overAvailable\}`\s*const isRefresh = key === quoteKeyRef\.current/.test(quoteEffect),
    'a refresh keeps the error on screen while it asks; an edit clears it': /if \(!isRefresh\) \{\s*setQuote\(null\)\s*setQuoteError\(null\)\s*\}/.test(quoteEffect),
    'it asks only with a coin and an amount the wallet can send': /if \(parsedAmount === null \|\| to === undefined \|\| overAvailable\) \{\s*setQuoteLoading\(false\)\s*return\s*\}/.test(quoteEffect),
    'a refresh asks at once': /isRefresh \? 0 : 600/.test(quoteEffect),
    'a quote that lands clears the error': /setQuote\(\{ toId: target\.id, amount, view, at: Date\.now\(\) \}\)\s*setQuoteError\(null\)/.test(quoteEffect),
  }
  check('L17 a quote that failed is no dead end: while the form shows the error the last ask ended in (the network unreachable, a pause, a refusal), it asks again on the same 20-second beat as a quote on screen, while the page is visible, for the same coin and amount, keeping the error on screen meanwhile, and a quote that lands replaces it; an edit still clears the error and asks at once',
    beat && Object.values(asksAgain).every(Boolean), `beat ${beat ? 'found' : 'not found'} | ${Object.entries(asksAgain).filter(([, ok]) => !ok).map(([k]) => `not found: ${k}`).join(' | ')}`)

  // The review's time, for a screen reader (audit 2026-12-16, screens-3). The countdown is a timer, which is never
  // spoken; at zero it turned into a status in the same node, words and all, which is not reliably spoken either;
  // nothing said a review had arrived, the focus fell to the page when Continue went, and Confirm went dim under
  // the user without a word. Now a live region of its own, beside the countdown, says three things, each once.
  const { reviewSays } = await import('../src/components/XSwapModal.tsx')
  const RAN_OUT = 'This review has run out, because swap prices move. Go back for a fresh quote.'
  const SHORT = 'Less than 15 seconds are left to confirm this swap.'
  // what the region says over a review's life, a quarter second at a time, from just under the seconds it arrived with
  const heard = (arrival) => {
    const said = []
    let last = ''
    for (let left = arrival * 1000 - 137; ; left = Math.max(0, left - 250)) {
      const now = reviewSays?.(left, arrival) ?? ''
      if (now !== last && now !== '') said.push(now)
      last = now
      if (left === 0) break
    }
    return said
  }
  const ready = (n) => `The review is ready. It can be confirmed for another ${n} seconds.`
  const lives = { 45: heard(45), 27: heard(27), 12: heard(12) }
  const countdownCode = modal.slice(modal.indexOf('export function ReviewCountdown('), modal.indexOf('export default function XSwapModal('))
  const preparingPart = cut('{step.kind === \'preparing\' && (', '{step.kind === \'prepare-error\' && (')
  const broadcastingPart = cut('{step.kind === \'broadcasting\' && (', '{step.kind === \'failed\' && (')
  const css = fileText('src/styles.css')
  const said = {
    'the region, apart from the line that counts each second, empty until it is in the page': /<p className="visually-hidden" role="status" aria-live="polite">\s*\{speaking \? reviewSays\(left, arrival\) : ''\}\s*<\/p>/.test(countdownCode) &&
      /const \[arrival\] = useState\(\(\) => Math\.ceil\(left \/ 1000\)\)/.test(countdownCode) && /const \[speaking, setSpeaking\] = useState\(false\)\s*useEffect\(\(\) => setSpeaking\(true\), \[\]\)/.test(countdownCode) &&
      /<p className="text-tertiary tnum" role="timer">/.test(countdownCode) && count1(countdownCode, /role="status"/g) === 1,
    'shown, never seen': /\.visually-hidden \{[^}]*position: absolute;[^}]*width: 1px;[^}]*height: 1px;[^}]*overflow: hidden;[^}]*clip: rect\(0, 0, 0, 0\);/.test(css),
    'the review takes the focus when it arrives': /<p className="text-secondary" ref=\{reviewTopRef\} tabIndex=\{-1\}>\s*Check everything/.test(reviewPart) &&
      /const reviewing = step\.kind === 'review' \? step\.prepared : null\s*useEffect\(\(\) => \{\s*if \(reviewing !== null\) reviewTopRef\.current\?\.focus\(\)\s*\}, \[reviewing\]\)/.test(modal),
    'Back takes it at run-out': /<button\s+type="button"\s+className="btn btn-ghost"\s+ref=\{reviewBackRef\}\s+onClick=\{\(\) => handleReviewBack\(step\.prepared\)\}\s*>/.test(reviewPart) &&
      /useEffect\(\(\) => \{\s*if \(reviewRanOut\) reviewBackRef\.current\?\.focus\(\)\s*\}, \[reviewRanOut\]\)/.test(modal),
    'preparing and sending are status regions': /^\{step\.kind === 'preparing' && \(\s*<div className="modal-state" role="status">/.test(preparingPart) && /^\{step\.kind === 'broadcasting' && \(\s*<div className="modal-state" role="status">/.test(broadcastingPart),
  }
  check('L18 a screen reader hears the review\'s time: the review takes the focus when it arrives, and a live region of its own, apart from the countdown (a timer, never spoken), says three things, each once: that the review is ready, with its seconds; that less than 15 seconds are left; that it has run out. Its words go a few seconds after the first, so no old figure stays there. At run-out Back takes the focus, since Confirm can\'t be pressed; preparing and sending are status regions',
    big(lives) === big({ 45: [ready(45), SHORT, RAN_OUT], 27: [ready(27), SHORT, RAN_OUT], 12: [SHORT, RAN_OUT] }) && reviewSays?.(45_000 - 5_001, 45) === '' && Object.values(said).every(Boolean),
    `${big(lives)} | ${Object.entries(said).filter(([, ok]) => !ok).map(([k]) => `not found: ${k}`).join(' | ')}`)

  // The form's verdict, for a screen reader (audit 2026-12-16, screens-6): a refusal or an error appeared with no
  // word, Continue read as dimmed with no reason, and the rate warning, an alert that stays in the page while the
  // quote refreshes, was spoken again, whole and at once, at every refresh that moved a figure.
  const { formVerdictSaid, nextFormSaid } = await import('../src/components/XSwapModal.tsx')
  const CAP_A = 'Most per swap is $500 for now. This would be about $1,000.00.'
  const CAP_B = 'Most per swap is $500 for now. This would be about $1,000.37.'
  const UNREACHED = `Couldn${APOS}t reach the swap network right now. Nothing was sent; try again in a few minutes.`
  const verdictOf = (o) => ({ loading: false, error: null, refused: null, ok: false, warn: false, ...o })
  const FLOOR = `The least this swap could pay is worth under 90% of what you${APOS}d send, by the wallet${APOS}s own prices, so the wallet stopped. Nothing was sent.`
  const V = { asking: verdictOf({ loading: true }), ready: verdictOf({ ok: true }), warn: verdictOf({ ok: true, warn: true }), capA: verdictOf({ refused: CAP_A }), capB: verdictOf({ refused: CAP_B }), floor: verdictOf({ refused: FLOOR }), unreached: verdictOf({ error: UNREACHED }), none: verdictOf({}) }
  // a form's life, verdict by verdict: what its live region holds after each
  const regionOver = (list) => {
    let held = { kind: '', text: '' }
    return list.map((v) => { held = nextFormSaid?.(held, formVerdictSaid?.(v)) ?? held; return held.text })
  }
  const READY_SAID = 'A quote is ready. Its figures are under You receive.'
  const WARN_SAID = 'A quote is ready, with a warning about its rate. Read the warning, and tick its box to go on.'
  const story = ['asking', 'ready', 'ready', 'ready', 'warn', 'warn', 'ready', 'asking', 'capA', 'capA', 'capB', 'capB', 'floor', 'asking', 'capA', 'unreached', 'unreached', 'ready', 'none']
  const heardForm = regionOver(story.map((k) => V[k]))
  const heardWant = ['', READY_SAID, READY_SAID, READY_SAID, WARN_SAID, WARN_SAID, READY_SAID, '', CAP_A, CAP_A, '', '', FLOOR, '', CAP_A, UNREACHED, UNREACHED, READY_SAID, '']
  const formSays = {
    'one live region, in the form whatever it shows, holding what the screen says': /<\/div>\s*<p className="visually-hidden" role="status" aria-live="polite">\s*\{formSaid\.text\}\s*<\/p>/.test(formPart) && count1(formPart, /aria-live=/g) === 1,
    'its words change only through nextFormSaid, on the verdict the form shows': /setFormSaid\(\(prev\) => nextFormSaid\(prev, verdictNow\)\)/.test(modal) && /\}, \[verdictNow\.kind, verdictNow\.text\]\)/.test(modal) &&
      /const verdictNow = formVerdictSaid\(\{\s*loading: quoteLoading,\s*error: quoteError,\s*refused: quote !== null && verdict !== null && !verdict\.ok \? verdict\.message : null,\s*ok: quote !== null && verdict !== null && verdict\.ok,\s*warn: formWarn,\s*\}\)/.test(modal) && count1(modal, /\bsetFormSaid\(/g) === 1,
    'Continue names what keeps it off, by the words on screen': /<button type="submit" className="btn btn-primary" disabled=\{!canContinue\} aria-describedby=\{continueWhy\}>/.test(formPart) &&
      /const continueWhy = canContinue\s*\? undefined\s*: amountError !== null\s*\? ids\.amount\s*: formWarn && !formAcked\s*\? `\$\{ids\.warn\} \$\{ids\.tick\}`\s*: ids\.why/.test(modal) &&
      count1(formPart, /id=\{ids\.why\}/g) === 4 && count1(formPart, /id=\{ids\.amount\}/g) === 1 && /<span className="field-hint field-hint-error" id=\{ids\.amount\}>\s*\{amountError\}/.test(formPart),
    'the form\'s warning is a group named by its headline; the review\'s, which never changes, stays an alert': /<div className="warning-box" role=\{onForm === undefined \? 'alert' : 'group'\} aria-labelledby=\{onForm\?\.head\}>/.test(modal) &&
      /<strong id=\{onForm\?\.head\}>You&rsquo;d receive about/.test(modal) && /<span id=\{onForm\?\.tick\}>I&rsquo;ve seen the difference/.test(modal) &&
      /\{ head: ids\.warn, tick: ids\.tick \},\s*\)\}/.test(formPart) && /rateWarning\(step\.prepared\.prices, step\.prepared\.to\.symbol, reviewAcked, \(on\) =>\s*setReviewAck\(on \? step\.prepared : null\),\s*\)/.test(reviewPart),
  }
  check('L19 a screen reader hears the form\'s verdict once each time it changes kind, through one live region that stays in the form: "a quote is ready" (without its figures, which move at every refresh), that it comes with a rate warning, a refusal or an error in the module\'s own words, and another refusal when the reason changes; a refresh that moves only a figure says nothing, and the old words leave the region unsaid; an edit empties it, so the next verdict is heard. Continue, while off, names the words on screen that say why (the amount, the reason under "You receive", or the warning and its box), and the form\'s rate warning is a group named by its headline, not an alert spoken again at each refresh',
    big(heardForm) === big(heardWant) && Object.values(formSays).every(Boolean),
    `${big(heardForm) === big(heardWant) ? '' : big(heardForm)} | ${Object.entries(formSays).filter(([, ok]) => !ok).map(([k]) => `not found: ${k}`).join(' | ')}`)
})

console.log('--- M. the store listing ---')
await group('M', async () => {
  const listing = fileText('extension/store/description.txt')
  const flat = listing.replace(/\s+/g, ' ')
  check('M1 the store description names the swap, once, and what the wallet checks of it: written on the device, paid only where two separately run servers agree, and only the user\'s own address named to receive',
    /A swap from Bitcoin, Dogecoin or Litecoin goes through THORChain, a separate network: /.test(flat) && /its instruction is written on your device/.test(flat) && /the address it pays must be the one two separately run servers agree on/.test(flat) &&
      /only your own address is named to receive the other coin\./.test(flat) && count1(listing, /THORChain/g) === 1)
  const rate = `${cfg.XSWAP_FEE_BPS / 100}%`
  check('M2 it discloses Kailah\'s fee on both kinds of swap, at the rate the wallet charges and as shown before confirming, in one place',
    flat.includes(`swaps between SOL and USDC, and from Bitcoin, Dogecoin or Litecoin into most of the others listed above (a ${rate} Kailah fee on each, shown before you confirm)`) && count1(listing, /Kailah fee/g) === 1 && count1(listing, /\d(?:\.\d+)?%/g) === 1, rate)
  // the store's keyword rule as check-netprefs I7 applies it: its list of words, its limit, its ticker test
  const netprefs = fileText('scripts/check-netprefs.mjs')
  const listed = (/const counts = Object\.fromEntries\(\[([^\]]+)\]/.exec(netprefs)?.[1].match(/'[a-z]+'/g) ?? []).map((w) => w.slice(1, -1))
  const prose = listing.replace(/https?:\/\/\S+/g, '').replace(/[a-z0-9.-]+\.(?:app|org)\b/g, '')
  const uses = Object.fromEntries(listed.map((w) => [w, count1(prose, new RegExp(`\\b${w}\\b`, 'gi'))]))
  const tickerList = /\b[A-Z]{2,5}\b(?:,\s*(?:and\s+)?[A-Z]{2,5}\b|\s+and\s+[A-Z]{2,5}\b){2,}/
  const over = Object.entries(uses).filter(([, n]) => n > 5).map(([w, n]) => `${w} ${n}`)
  const nine = ['Bitcoin', 'Dogecoin', 'Litecoin', 'Ethereum', 'Base', 'Arbitrum One', 'BNB Chain', 'Solana', 'TRON'].filter((n) => !new RegExp(`\\b${n}\\b`).test(listing))
  check('M3 with the swap in it, the description still keeps the store\'s keyword rule as the listing check applies it (the same words, none more than five times, no list of tickers) and still names all nine networks',
    listed.length >= 15 && ['swap', 'swaps', 'bitcoin', 'dogecoin', 'litecoin', 'wallet'].every((w) => listed.includes(w)) && over.length === 0 && !tickerList.test(prose) && tickerList.test('BTC, DOGE, LTC and SOL') && nine.length === 0 && /check\('I7 /.test(netprefs),
    [...over, ...nine.map((n) => `unnamed: ${n}`), JSON.stringify(Object.fromEntries(Object.entries(uses).filter(([, n]) => n > 3)))].join(' | '))
  const extDoc = fileText('docs/extension.md').replace(/\s+/g, ' ')
  // Released means a version that ships the swap (2.9.0 or later) with it switched on. Switched on in a build of
  // an earlier version is a release candidate, and the store's copy of the wallet still has no such swap.
  const version = String(JSON.parse(fileText('package.json') || '{}').version)
  const [major, minor] = version.split('.').map(Number)
  const released = cfg.xswapOn?.() === true && (major > 2 || (major === 2 && minor >= 9))
  // the privacy disclosure as the notes give it for the store's form: its bullet, up to the next one in bold
  // (the note on the description quotes its words, so the whole page is no measure of it)
  const disclosure = /\*\*Data usage and privacy disclosure\.\*\*(.*?)(?= - \*\*|$)/.exec(extDoc)?.[1]
  check('M4 until the release that ships the swap (2.9.0) is cut, the listing notes say its two sentences on the swap wait for that release: the store must not advertise what its copy of the wallet doesn\'t do (switched on in a build of an earlier version is a release candidate, not a release); from 2.9.0 the privacy disclosure no longer says the swap is switched off or not yet released',
    released
      ? disclosure !== undefined && !/not in a released version yet|switched off in this version/.test(disclosure)
      : /\*\*Not before the release that ships the swap \(2\.9\.0\)\.\*\*/.test(extDoc) && /paste it into the store with that release, never earlier/.test(extDoc),
    `swaps on: ${cfg.xswapOn?.()}, version ${version}${disclosure === undefined ? ', no privacy disclosure found' : ''}`)
  // The swap's one risk left open by decision (two operators that agree are no proof of where a swap is sent, so
  // the cap bounds it; docs/cross-chain-swap.md 4.1) is on the list of open risks SECURITY.md sends a reporter to,
  // as check-pending Q4 holds the two-windows one, from the release that ships the swap on.
  const review = fileText('SECURITY-REVIEW-2026-10-21.md')
  const residual = review.slice(review.indexOf('### Residual risks'), review.indexOf('## Suggested fix order'))
  const swapRisk = residual.split(/\n(?=\d+\. )/).find((i) => /Where a swap is sent/.test(i)) ?? ''
  check('M5 from the release that ships the swap (2.9.0), its risk left open by decision (two servers that agree are no proof of where a swap is sent) is on the list of open risks SECURITY.md sends reporters to, with the cap that bounds it',
    !released ||
      (/by\s+decision/.test(swapRisk) && /not proof/.test(swapRisk) && new RegExp(`\\$${cfg.XSWAP_CAP_USD}\\b`).test(swapRisk) &&
        /"Residual risks" in\s+\[SECURITY-REVIEW-2026-10-21\.md\]/.test(fileText('SECURITY.md'))),
    swapRisk.split('\n')[0] || 'no item names it')
})

console.log(failures === 0 ? '\nAll cross-chain swap checks passed.' : `\n${failures} CHECK(S) FAILED.`)
process.exit(failures === 0 ? 0 : 1)
