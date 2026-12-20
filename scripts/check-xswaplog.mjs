// check-xswaplog.mjs — OFFLINE (a fake browser storage, no network).
//
// The wallet's record of the swaps it has sent (src/lib/xswaplog.ts) is
// display state, and three things still hang on it: which swaps the status
// check goes on asking about, whether a row that says "could not be found"
// can be put right, and whether a swap under way keeps its row at all.
// check-xswap.mjs section G holds the basics (ciphertext at rest, every row
// checked on the way back in, nothing written after a lock). This suite holds
// the rules that came out of the review of 2026-12-08, each seen to fail on a
// broken copy of the module first. It proves:
//   A. moves: a row goes from one state to another only as the table allows
//      (all 81 pairs, 33 allowed), a row no longer followed takes no change,
//      what was signed never changes whatever a change carries, and a payout
//      or refund id is stored only in the write that moves the row to a state
//      that has one;
//   B. the status check's three notes (unseenAt, shown, final): where each is
//      taken and where it is left out, that a new record brings none in, that
//      they come back after a lock, and what a build that doesn't know them
//      does to them (it writes the row back without them: the row is followed
//      and asked about again, and nothing else changes);
//   C. `unless`: asked once, in the same turn as the write, and a yes cancels
//      the write, so "a send of this swap is under way" is true of the moment
//      a row would be marked as not found;
//   D. reopenXSwap: `lost` back to `sent` and nothing else, the one way back
//      to `sent`, named by no module but the one that sends;
//   E. followed rows (unfinished, and `lost` or `none` not yet final), and
//      pruning that never drops one;
//   F. rows this build can't read: kept as they were through every write,
//      after its own rows, outside the limit, a hundred at most; replaced by
//      a readable row for the same transaction; reported, and never recorded
//      over;
//   G. a list a newer version wrote: shown, and written by nothing;
//   H. two windows, run as two copies of the module on one storage: what
//      each keeps of the other's writes, and what is still lost when two
//      writes cross, since this version takes no lock across windows; and a
//      window whose write the browser refused (quota full), which reads
//      storage again with its own unsaved changes put back on top
//      (mergeXSwaps): other windows' rows survive its next write, a row
//      both windows wrote moves on only as the table allows, a `lost` or a
//      lone `final` (read from what was missing) gives way to what the other
//      window read since, a row the other window ended and pruned stays off
//      while one it only settled for good comes back (also once this window
//      had read it settled), this window's prune of a row it read as ended
//      goes over such a `final`, rows this build can't read and a newer
//      list stand as stored, and no value storage holds makes the merge
//      throw (2026-12-16; H7e and H7f, 2026-12-17);
//   J. the module's own rules: what it imports, and what its header says.
// Every address here is the public BIP39 test vector's or made up from it;
// every transaction id is a hash of a label.
//
// Run from the repo root: npx tsx scripts/check-xswaplog.mjs
const { readFileSync, existsSync, readdirSync, statSync, mkdtempSync, mkdirSync, copyFileSync, writeFileSync, symlinkSync, rmSync } = await import('node:fs')
const { createHash } = await import('node:crypto')
const { tmpdir } = await import('node:os')
const { join, resolve, dirname } = await import('node:path')
const { pathToFileURL } = await import('node:url')
const { mnemonicToSeedSync } = await import('@scure/bip39')
const { HDKey } = await import('@scure/bip32')
const { p2wpkh } = await import('@scure/btc-signer')

// --- a fake browser: storage a case can watch being read ---------------------
const store = new Map()
const hooks = { read: null }
globalThis.localStorage = {
  getItem: (k) => {
    hooks.read?.(k)
    return store.has(k) ? store.get(k) : null
  },
  setItem: (k, v) => void store.set(k, String(v)),
  removeItem: (k) => void store.delete(k),
}
// The next encryption waits until it is let go: a write caught between a
// window reading the list and its new copy reaching storage.
const realEncrypt = crypto.subtle.encrypt.bind(crypto.subtle)
let held = null
const holds = []
crypto.subtle.encrypt = async (...args) => {
  if (held !== null) {
    const h = held
    held = null
    h.reached()
    await h.go
  }
  return realEncrypt(...args)
}
const holdNextWrite = () => {
  let release
  let reached
  const at = new Promise((r) => { reached = r })
  held = { go: new Promise((r) => { release = r }), reached }
  holds.push(release)
  return { release, reached: at }
}

const sec = await import('../src/lib/securestore.ts')
const xlog = await import('../src/lib/xswaplog.ts')
const { CHAINS } = await import('../src/lib/networks.ts')
const { isAddressOn } = await import('../src/lib/addrcheck.ts')
// A second copy of the store on the same storage, with no record module on
// top: it writes what another build of the wallet would write, and reads back
// what is on the disk whatever this window believes.
const other = await import('../src/lib/securestore.ts?window=xswaplog-other')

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
// One group that stops is one FAIL line; the groups after it still run.
const group = async (label, fn) => {
  try {
    await fn()
  } catch (e) {
    check(`${label} ran to its end`, false, `stopped by ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`)
  } finally {
    // a group that stopped half-way leaves no write waiting and no hook behind
    hooks.read = null
    held = null
    for (const release of holds.splice(0)) release()
  }
}
const big = (v) => JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? `${x}n` : x))
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// --- the test wallet, and rows made up from it -------------------------------
const MN = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'
const VEC = { btc: 'bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu', ltc: 'ltc1qjmxnz78nmc8nq77wuxh25n2es7rzm5c2rkk4wh' }
const root = HDKey.fromMasterSeed(mnemonicToSeedSync(MN))
// someone else's address on a coin's network: a key of the test wallet no account uses
const stranger = (chain, n) => p2wpkh(root.derive(`m/7'/${n}'`).publicKey, chain.network).address
const PAID_TO = stranger(CHAINS.btc, 1)
const REFUND_TO = stranger(CHAINS.btc, 2)
const txidOf = (label) => createHash('sha256').update(`xswaplog check ${label}`).digest('hex')
// an id as a chain that writes them in base58 would, capitals and small letters both: made up from a hash too
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
const base58ish = (label) => [...createHash('sha512').update(`xswaplog check ${label}`).digest()].map((b) => B58[b % 58]).join('')
const KEY = 'kailah.sec.xswaps'
const T0 = Date.UTC(2026, 11, 8, 22, 30, 0)
const STATES = ['sent', 'seen', 'swapping', 'paying', 'paid', 'refunded', 'part', 'none', 'lost']
const SIGNED = ['from', 'txid', 'ts', 'amount', 'to', 'toAddress', 'expected', 'minimum', 'memo', 'vault', 'refundAddress']
const carriesOut = (s) => s === 'paid' || s === 'part'
const carriesRefund = (s) => s === 'refunded' || s === 'part'
// a row as storage holds it (amounts as strings of digits) ...
const stored = (label, o = {}) => ({
  from: 'btc', txid: txidOf(label), ts: T0, amount: '400000', to: 'ltc', toAddress: VEC.ltc, expected: '533487198', minimum: '528152326',
  memo: `=:l:${VEC.ltc}:528152326/1/1:t:50`, vault: PAID_TO, refundAddress: REFUND_TO, state: 'sent', ...o,
})
// ... and as a caller hands one over (amounts as whole numbers)
const record = (label, o = {}) => ({ ...stored(label), amount: 400000n, expected: 533487198n, minimum: 528152326n, ...o })
const sameSigned = (a, b) => a !== undefined && b !== undefined && SIGNED.every((f) => String(a[f]) === String(b[f]))

const fresh = async () => {
  sec.clearSecureStore()
  other.lockSecureStore()
  store.clear()
  await sec.unlockSecureStore(MN)
  await other.unlockSecureStore(MN)
  return sec.storeSession()
}
// this window's last write has reached storage, or been refused
const landed = () => sec.securePersisted('xswaps')
// what storage holds now, opened with the wallet's key by the other copy of the store
const onDisk = async () => {
  await landed()
  await other.refreshSecure('xswaps')
  return other.secureGet('xswaps')
}
// another build writes the list; this window then reads it, as it does before every decision
const putBlob = async (blob) => {
  await landed()
  other.secureSet('xswaps', blob)
  await other.securePersisted('xswaps')
  await xlog.syncXSwaps()
}
const put = (list, v = 1) => putBlob({ v, list })
// a row in a few words, for the line a check prints
const brief = (r) => (r === null || r === undefined ? String(r) : [r.state, r.outId?.slice(0, 6), r.refundId?.slice(0, 6), r.unseenAt === undefined ? undefined : `unseen +${r.unseenAt - T0}`, r.shown && 'shown', r.final && 'final'].filter(Boolean).join(' '))
const stateOf = (label) => xlog.findXSwap('btc', txidOf(label))?.state
const JARGON = /\b(?:memos?|vaults?|affiliates?|instructions?|utxos?|rbf|slippage)\b/i

// Source text without its comments, and which modules a file loads with it,
// followed to the end (`import type` loads nothing). Used to find who calls
// what (D), to copy the record module and all it needs into a second
// "window" (H), and to hold the module to what it may load (J).
const bare = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const imports = (s) => [...bare(s).matchAll(/(?:^|\n)\s*(?:import|export)\s+(type\s+)?(?:([\w*${}\s,]+?)\s+from\s+)?['"]([^'"]+)['"]/g)]
  .map((m) => ({ type: m[1] !== undefined || /^\{\s*(?:type\s+[\w$]+(?:\s+as\s+[\w$]+)?\s*,?\s*)+\}$/.test((m[2] ?? '').trim()), from: m[3] }))
const reach = (start) => {
  const seen = new Set()
  const todo = [start]
  while (todo.length > 0) {
    const f = todo.pop()
    if (seen.has(f) || !existsSync(f)) continue
    seen.add(f)
    for (const i of imports(readFileSync(f, 'utf8'))) if (!i.type && i.from.startsWith('.')) todo.push(join(dirname(f), i.from).split('\\').join('/').replace(/\.ts$/, '') + '.ts')
  }
  return seen
}

check('0 the test addresses are valid where the rows put them, and the made-up id of another kind has both cases and is no hex id', isAddressOn('utxo', 'btc', PAID_TO) && isAddressOn('utxo', 'btc', REFUND_TO) && isAddressOn('utxo', 'ltc', VEC.ltc) && PAID_TO !== REFUND_TO && PAID_TO !== VEC.btc &&
  /[A-Z]/.test(base58ish('f id of another kind')) && /[a-z]/.test(base58ish('f id of another kind')) && !/^[0-9a-fA-F]{64}$/.test(base58ish('f id of another kind')))

console.log('--- A. moves ---')
// What each state may become, written out from the decision, not taken from the module.
const MAY = {
  sent: ['seen', 'swapping', 'paying', 'paid', 'refunded', 'part', 'none', 'lost'],
  seen: ['swapping', 'paying', 'paid', 'refunded', 'part', 'none'],
  swapping: ['paying', 'paid', 'refunded', 'part', 'none'],
  paying: ['paid', 'refunded', 'part', 'none'],
  lost: ['seen', 'swapping', 'paying', 'paid', 'refunded', 'part', 'none'],
  none: ['paid', 'refunded', 'part'],
  paid: [],
  refunded: [],
  part: [],
}
await group('A', async () => {
  const session = await fresh()
  const OUT0 = txidOf('a payout from before')
  const REF0 = txidOf('a refund from before').toUpperCase()
  const OUT1 = txidOf('a payout said now')
  const REF1 = txidOf('a refund said now').toUpperCase()
  const ids0 = (s) => ({ ...(carriesOut(s) && { outId: OUT0 }), ...(carriesRefund(s) && { refundId: REF0 }) })
  const pairs = STATES.flatMap((from) => STATES.map((to) => ({ from, to, allowed: MAY[from].includes(to), row: stored(`a ${from} to ${to}`, { state: from, ...ids0(from) }) })))
  await put(pairs.map((p) => p.row))
  // every change also carries other figures for all that was signed
  const OTHER = { amount: 1n, expected: 1n, minimum: 1n, memo: '=:b:x:1/1/1:x:50', vault: stranger(CHAINS.btc, 20), toAddress: stranger(CHAINS.ltc, 21), refundAddress: stranger(CHAINS.btc, 22), ts: 1, to: 'doge', from: 'ltc', txid: txidOf('another id') }
  const wrong = []
  for (const p of pairs) {
    const got = await xlog.updateXSwap('btc', p.row.txid, { ...OTHER, state: p.to, outId: OUT1, refundId: REF1 }, session)
    const now = xlog.findXSwap('btc', p.row.txid)
    if ((got !== null) !== p.allowed || now?.state !== (p.allowed ? p.to : p.from) || (got !== null && got.state !== p.to)) wrong.push(`${p.from} to ${p.to}: ${got === null ? 'refused' : `moved to ${got.state}`}`)
  }
  check(`A1 all ${pairs.length} pairs of states, each on a row of its own: the ${pairs.filter((p) => p.allowed).length} moves the table allows are made and the other ${pairs.filter((p) => !p.allowed).length} are refused (sent to anything; seen, swapping and paying only onward, never to lost; lost to anything but sent; none only to an ending that pays; paid, refunded and part nowhere)`,
    pairs.length === 81 && pairs.filter((p) => p.allowed).length === 33 && wrong.length === 0, wrong.join(', '))
  const disk = await onDisk()
  const diskRow = new Map(disk.list.map((r) => [r.txid, r]))
  const offDisk = pairs.filter((p) => diskRow.get(p.row.txid)?.state !== (p.allowed ? p.to : p.from)).map((p) => `${p.from} to ${p.to}: ${diskRow.get(p.row.txid)?.state}`)
  check('A1b ...and storage says the same of all 81 after a lock and unlock, in a list still marked v 1', await (async () => {
    sec.lockSecureStore()
    await sec.unlockSecureStore(MN)
    return disk.v === 1 && disk.list.length === 81 && offDisk.length === 0 && pairs.every((p) => stateOf(`a ${p.from} to ${p.to}`) === (p.allowed ? p.to : p.from))
  })(), offDisk.join(', '))
  const resigned = pairs.filter((p) => !sameSigned(diskRow.get(p.row.txid), p.row)).map((p) => `${p.from} to ${p.to}`)
  check('A2 nothing that was signed can be rewritten: each of those 81 changes carried another amount, instruction, address paid, receiving address, minimum, refund address, coin, id and time, and all 81 rows still hold what they were recorded with',
    resigned.length === 0 && diskRow.size === 81, resigned.join(', '))
  const idsOff = pairs.filter((p) => {
    const r = diskRow.get(p.row.txid)
    const out = p.allowed ? (carriesOut(p.to) ? OUT1 : undefined) : p.row.outId
    const refund = p.allowed ? (carriesRefund(p.to) ? REF1 : undefined) : p.row.refundId
    return r?.outId !== out || r?.refundId !== refund
  }).map((p) => `${p.from} to ${p.to}: ${diskRow.get(p.row.txid)?.outId?.slice(0, 6)} ${diskRow.get(p.row.txid)?.refundId?.slice(0, 6)}`)
  check('A3 a payout id is stored only by a move to paid or part, a refund id only by a move to refunded or part: each of the 81 changes carried both, the 33 moves kept exactly the ids their new state has, and a refused change replaced no id a row ended with',
    idsOff.length === 0, idsOff.join(', '))

  const s2 = await fresh()
  await put([stored('a ids paying', { state: 'paying' }), stored('a ids sent'), stored('a ids bad', { state: 'paying' }), stored('a ids none', { state: 'none' }), stored('a ids lost', { state: 'lost' })])
  const alone = await xlog.updateXSwap('btc', txidOf('a ids paying'), { outId: OUT1, refundId: REF1 }, s2)
  const staying = await xlog.updateXSwap('btc', txidOf('a ids sent'), { state: 'sent', outId: OUT1, refundId: REF1 }, s2)
  const bad = await xlog.updateXSwap('btc', txidOf('a ids bad'), { state: 'part', outId: `<b>${'a'.repeat(40)}</b>`, refundId: 'zz' }, s2)
  const late = await xlog.updateXSwap('btc', txidOf('a ids bad'), { state: 'part', outId: OUT1, refundId: REF1 }, s2)
  const fromNone = await xlog.updateXSwap('btc', txidOf('a ids none'), { state: 'paid', outId: OUT1 }, s2)
  const fromLost = await xlog.updateXSwap('btc', txidOf('a ids lost'), { state: 'refunded', refundId: REF1 }, s2)
  check('A3b an id with no move beside it, or beside the state the row already has, is not stored; one that isn\'t letters and digits is left out while its state still counts, and can\'t be added afterwards; a row leaving `none` or `lost` for an ending takes that ending\'s id',
    alone === null && staying === null && xlog.findXSwap('btc', txidOf('a ids paying')).outId === undefined && xlog.findXSwap('btc', txidOf('a ids sent')).refundId === undefined &&
      bad?.state === 'part' && bad.outId === undefined && bad.refundId === undefined && late === null && xlog.findXSwap('btc', txidOf('a ids bad')).outId === undefined &&
      fromNone?.state === 'paid' && fromNone.outId === OUT1 && fromLost?.state === 'refunded' && fromLost.refundId === REF1, [alone, staying, bad, late, fromNone, fromLost].map(brief).join(', '))

  // rows the status check no longer follows
  const s3 = await fresh()
  const frozenRows = [stored('a lost for good', { state: 'lost', final: true }), stored('a none for good', { state: 'none', final: true }), stored('a paid', { state: 'paid', outId: OUT0 }), stored('a refunded', { state: 'refunded', refundId: REF0 }), stored('a part', { state: 'part', outId: OUT0, refundId: REF0 })]
  await put(frozenRows)
  const before = store.get(KEY)
  const taken = []
  for (const row of frozenRows) {
    for (const change of [...STATES.map((state) => ({ state, outId: OUT1, refundId: REF1 })), { shown: true }, { unseenAt: T0 + 1 }, { unseenAt: null }, { final: true }, { state: row.state, shown: true, final: true }]) {
      if ((await xlog.updateXSwap('btc', row.txid, change, s3)) !== null) taken.push(`${row.state}${row.final ? ' (final)' : ''}: ${big(change)}`)
    }
  }
  const reopened = [await xlog.reopenXSwap('btc', txidOf('a lost for good'), s3), await xlog.reopenXSwap('btc', txidOf('a none for good'), s3)]
  await xlog.dropXSwap('btc', txidOf('a lost for good'), s3)
  await landed()
  check(`A4 a row that is no longer followed is frozen: a lost or none row marked final, and a paid, refunded or part row, take none of ${STATES.length + 5} changes each (every state, each note), can't be reopened or dropped, and storage is not written at all`,
    taken.length === 0 && reopened.every((r) => r === false) && store.get(KEY) === before && same((await onDisk()).list, frozenRows), taken.slice(0, 4).join(' | '))

  const s4 = await fresh()
  await put([stored('a odd')])
  const odd = []
  for (const change of [{ state: 'done', shown: true }, { state: 'constructor' }, { state: '__proto__', unseenAt: T0 }, { state: 5 }, { state: null, shown: true }, null, undefined, 'lost', 7, []]) {
    const e = await rejects(async () => { if ((await xlog.updateXSwap('btc', txidOf('a odd'), change, s4)) !== null) throw new Error('taken') })
    if (e !== null) odd.push(`${big(change)}: ${e.message}`)
  }
  const kept = xlog.findXSwap('btc', txidOf('a odd'))
  check('A5 a state nobody defined refuses the whole change, the notes beside it included, and a change that is no object changes nothing; neither throws', odd.length === 0 && kept.state === 'sent' && kept.shown === undefined && kept.unseenAt === undefined, odd.join(' | '))
  const moved = await xlog.updateXSwap('btc', txidOf('a odd').toUpperCase(), { state: 'seen' }, s4)
  const again = await xlog.updateXSwap('btc', txidOf('a odd'), { state: 'seen' }, s4)
  const nobody = await xlog.updateXSwap('btc', txidOf('a row nobody recorded'), { state: 'seen' }, s4)
  const elsewhere = await xlog.updateXSwap('ltc', txidOf('a odd'), { state: 'swapping' }, s4)
  if (moved !== null) moved.state = 'paid'
  check('A6 an update resolves the row as it now stands (a copy: changing it changes nothing here), found by its id in capitals too, and null when nothing was written: the same state again, a transaction with no row, the same id under another coin',
    moved !== null && moved.txid === txidOf('a odd') && sameSigned(moved, record('a odd')) && stateOf('a odd') === 'seen' && again === null && nobody === null && elsewhere === null, `row ${stateOf('a odd')}; ${[again, nobody, elsewhere].map(brief).join(', ')}`)
})

console.log('--- B. the status check\'s notes ---')
await group('B', async () => {
  const session = await fresh()
  await put([stored('b sent'), stored('b seen', { state: 'seen' }), stored('b swapping', { state: 'swapping' }), stored('b paying', { state: 'paying' }), stored('b lost', { state: 'lost' }), stored('b none', { state: 'none' }),
    stored('b leaves'), stored('b leaves at once')])
  const up = (label, change, opts) => xlog.updateXSwap('btc', txidOf(label), change, session, opts)
  const row = (label) => xlog.findXSwap('btc', txidOf(label))
  const set = await up('b sent', { unseenAt: T0 + 5 })
  const sameAgain = await up('b sent', { unseenAt: T0 + 5 })
  const later = await up('b sent', { state: 'sent', unseenAt: T0 + 9 })
  const junk = []
  for (const v of [NaN, -1, 0, 1.5, '5', Infinity, {}, true, 2 ** 53, undefined]) if ((await up('b sent', { unseenAt: v })) !== null) junk.push(String(v))
  const stillThere = row('b sent').unseenAt
  const cleared = await up('b sent', { unseenAt: null })
  const clearedAgain = await up('b sent', { unseenAt: null })
  check('B1 the first "never seen" is written on a row still sent, replaced by a later one, and cleared by null; the same value again, or a value that is no time, writes nothing',
    set?.unseenAt === T0 + 5 && sameAgain === null && later?.unseenAt === T0 + 9 && junk.length === 0 && stillThere === T0 + 9 && cleared !== null && cleared.unseenAt === undefined && !('unseenAt' in cleared) && clearedAgain === null, `${[set, later, cleared].map(brief).join(', ')}; taken as a time: ${junk.join() || 'none'}`)
  const elsewhere = []
  for (const label of ['b seen', 'b swapping', 'b paying', 'b lost', 'b none']) if ((await up(label, { unseenAt: T0 + 5 })) !== null || row(label).unseenAt !== undefined) elsewhere.push(label)
  await up('b leaves', { unseenAt: T0 + 20 })
  const left = await up('b leaves', { state: 'seen' })
  const atOnce = await up('b leaves at once', { state: 'lost', unseenAt: T0 + 30 })
  const diskNotes = (await onDisk()).list.filter((r) => 'unseenAt' in r).map((r) => r.state)
  check('B1b ...and it is a note about a sent row only: not taken on a row in any other state, gone when the row leaves `sent` (to seen, and to lost in the same write that carried one), in memory and in storage',
    elsewhere.length === 0 && left?.state === 'seen' && left.unseenAt === undefined && atOnce?.state === 'lost' && atOnce.unseenAt === undefined && diskNotes.length === 0, `taken elsewhere: ${elsewhere.join() || 'nowhere'}; still in storage: ${diskNotes.join() || 'none'}`)

  const shown = await up('b sent', { shown: true })
  const shownAgain = await up('b sent', { shown: true })
  const unset = []
  for (const v of [false, null, 0, 1, 'true', undefined]) if ((await up('b sent', { shown: v })) !== null) unset.push(String(v))
  const through = [(await up('b sent', { state: 'swapping' }))?.shown, (await up('b sent', { state: 'paid', outId: txidOf('b out') }))?.shown]
  const withMove = await up('b lost', { state: 'seen', shown: true })
  check('B2 "the coin\'s data service has shown it" is set once and never unset: no other value is taken, it stays through every later move, and it can come in the same write as the move out of `lost`',
    shown?.shown === true && shownAgain === null && unset.length === 0 && through.every((v) => v === true) && withMove?.state === 'seen' && withMove.shown === true, `${[shown, withMove].map(brief).join(', ')}; unset by: ${unset.join() || 'nothing'}`)

  const s2 = await fresh()
  await put([stored('b2 lost', { state: 'lost' }), stored('b2 none', { state: 'none' }), ...['sent', 'seen', 'swapping', 'paying'].map((state) => stored(`b2 ${state}`, { state })), stored('b2 ends lost'), stored('b2 ends none', { state: 'swapping' }),
    stored('b2 pays', { state: 'none' }), stored('b2 same', { state: 'lost' }), stored('b2 odd', { state: 'lost' })])
  const up2 = (label, change) => xlog.updateXSwap('btc', txidOf(label), change, s2)
  const followedIds = () => xlog.followedXSwaps().map((r) => r.txid)
  const early = []
  for (const state of ['sent', 'seen', 'swapping', 'paying']) if ((await up2(`b2 ${state}`, { final: true })) !== null) early.push(state)
  const endsLost = await up2('b2 ends lost', { state: 'lost', final: true })
  const endsNone = await up2('b2 ends none', { state: 'none', final: true })
  const pays = await up2('b2 pays', { state: 'paid', final: true, outId: txidOf('b2 out') })
  const oddValues = []
  for (const v of [false, 1, 'true', null]) if ((await up2('b2 odd', { final: v })) !== null) oddValues.push(String(v))
  const stillFollowed = ['b2 ends lost', 'b2 ends none', 'b2 odd'].every((l) => followedIds().includes(txidOf(l)))
  const lostFinal = await up2('b2 lost', { final: true })
  const noneFinal = await up2('b2 none', { final: true })
  const sameState = await up2('b2 same', { state: 'lost', final: true })
  const laterCheck = await up2('b2 ends lost', { final: true })
  check('B3 `final` takes a write of its own, on a row that already is lost or none: it is not taken on an unfinished row, and the write that ends a row (lost, none, or paid from none) makes the move and leaves `final` out, so the row is still followed; the next check that says the same may then set it',
    early.length === 0 && endsLost?.state === 'lost' && endsLost.final === undefined && endsNone?.state === 'none' && endsNone.final === undefined && pays?.state === 'paid' && pays.final === undefined && oddValues.length === 0 && stillFollowed &&
      lostFinal?.final === true && noneFinal?.final === true && sameState?.final === true && laterCheck?.final === true && !['b2 lost', 'b2 none', 'b2 same', 'b2 ends lost'].some((l) => followedIds().includes(txidOf(l))),
    [endsLost, endsNone, pays, lostFinal, noneFinal, sameState, laterCheck].map(brief).join(', '))

  const s3 = await fresh()
  xlog.recordXSwap({ ...record('b3 new'), unseenAt: T0, shown: true, final: true }, s3)
  xlog.recordXSwap({ ...record('b3 new lost'), state: 'lost', final: true, shown: true }, s3)
  const n1 = xlog.findXSwap('btc', txidOf('b3 new'))
  const n2 = xlog.findXSwap('btc', txidOf('b3 new lost'))
  check('B4 a new record brings no note in: recorded with all three, the row has none, and a row recorded as lost and final is followed like any lost row',
    n1 !== undefined && !('unseenAt' in n1) && !('shown' in n1) && !('final' in n1) && n2?.state === 'lost' && !('final' in n2) && !('shown' in n2) && xlog.followedXSwaps().length === 2, [n1, n2].map(brief).join(', '))

  const s4 = await fresh()
  await put([stored('b4 sent'), stored('b4 lost', { state: 'lost' }), stored('b4 none', { state: 'none' }), stored('b4 swapping', { state: 'swapping' })])
  await xlog.updateXSwap('btc', txidOf('b4 sent'), { unseenAt: T0 + 77, shown: true }, s4)
  await xlog.updateXSwap('btc', txidOf('b4 lost'), { final: true }, s4)
  await xlog.updateXSwap('btc', txidOf('b4 none'), { shown: true }, s4)
  await xlog.updateXSwap('btc', txidOf('b4 none'), { final: true }, s4)
  await xlog.updateXSwap('btc', txidOf('b4 swapping'), { shown: true }, s4)
  const notesOf = () => ['b4 sent', 'b4 lost', 'b4 none', 'b4 swapping'].map((l) => { const r = xlog.findXSwap('btc', txidOf(l)); return [r?.state, r?.unseenAt, r?.shown, r?.final] })
  const wrote = notesOf()
  const diskRows = (await onDisk()).list
  sec.lockSecureStore()
  const whileLocked = xlog.xswaps().length
  await sec.unlockSecureStore(MN)
  const expectNotes = [['sent', T0 + 77, true, undefined], ['lost', undefined, undefined, true], ['none', undefined, true, true], ['swapping', undefined, true, undefined]]
  check('B5 the three notes come back after a lock and unlock as they were written, and storage holds them as a number and two plain trues',
    same(wrote, expectNotes) && whileLocked === 0 && same(notesOf(), expectNotes) && diskRows.find((r) => r.txid === txidOf('b4 sent')).unseenAt === T0 + 77 && diskRows.find((r) => r.txid === txidOf('b4 sent')).shown === true &&
      diskRows.find((r) => r.txid === txidOf('b4 lost')).final === true && xlog.followedXSwaps().map((r) => r.txid).sort().join() === [txidOf('b4 sent'), txidOf('b4 swapping')].sort().join(), xlog.xswaps().map(brief).join(', '))

  // An older build: one from before the notes existed writes each row back
  // with the fields it knew. (No released build is older than the notes; the
  // same happens to any field a later build adds and this one doesn't know.)
  const KNEW = [...SIGNED, 'state', 'outId', 'refundId']
  const older = (await onDisk()).list.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => KNEW.includes(k))))
  await put(older)
  const after = notesOf()
  const followedAgain = xlog.followedXSwaps().length
  const backToFinal = await xlog.updateXSwap('btc', txidOf('b4 lost'), { final: true }, sec.storeSession())
  check('B6 a build that doesn\'t know the notes writes the rows back without them, and that is all it costs: every state and signed figure is as it was, the lost and the none row are followed again (so asked about once more, and marked final again by that check), and the sent row\'s first "never seen" and "shown" are forgotten (two fresh answers are needed again before `lost`)',
    same(after, [['sent', undefined, undefined, undefined], ['lost', undefined, undefined, undefined], ['none', undefined, undefined, undefined], ['swapping', undefined, undefined, undefined]]) &&
      followedAgain === 4 && backToFinal?.final === true && xlog.followedXSwaps().length === 3 && older.every((o) => sameSigned(xlog.findXSwap('btc', o.txid), o)), `${after.map((n) => n.filter((x) => x !== undefined).join(' ')).join(', ')}; ${followedAgain} followed`)

  await fresh()
  await put([stored('b5 seen', { state: 'seen', unseenAt: T0 }), stored('b5 lost', { state: 'lost', unseenAt: T0 }), stored('b5 paid', { state: 'paid', final: true, outId: txidOf('b5 out') }), stored('b5 sent', { final: true, shown: 'yes', unseenAt: 'soon' }),
    stored('b5 swapping', { state: 'swapping', final: true, unseenAt: -5, shown: 1 })])
  const read = xlog.xswaps()
  check('B7 a note that isn\'t right, or sits on a state it has no meaning for, is left out on reading and never spoils the row: all five rows read, with no note, and none counts as a row this build can\'t read',
    read.length === 5 && read.every((r) => !('unseenAt' in r) && !('shown' in r) && !('final' in r)) && ['b5 seen', 'b5 lost', 'b5 paid', 'b5 sent', 'b5 swapping'].every((l) => xlog.xswapUnreadable('btc', txidOf(l)) === false), read.map(brief).join(', '))
})

console.log('--- C. `unless` ---')
await group('C', async () => {
  const session = await fresh()
  await put([stored('c yes'), stored('c order'), stored('c during'), stored('c same'), stored('c seen', { state: 'seen' }), stored('c note'), stored('c throws')])
  const before = store.get(KEY)
  let asked = 0
  const cancelled = await xlog.updateXSwap('btc', txidOf('c yes'), { state: 'lost' }, session, { unless: () => { asked++; return true } })
  await landed()
  check('C1 a yes from `unless` cancels the write: the update resolves null, the row is still `sent`, and storage was not written', cancelled === null && asked === 1 && stateOf('c yes') === 'sent' && store.get(KEY) === before, `asked ${asked} time(s), row ${stateOf('c yes')}`)

  const order = []
  const off = xlog.onXSwapsChange(() => order.push('written'))
  const went = await xlog.updateXSwap('btc', txidOf('c order'), { state: 'lost' }, session, { unless: () => { order.push('asked'); queueMicrotask(() => order.push('the next turn')); return false } })
  off()
  check('C2 it is asked once, immediately before the write and in the same turn: a no is followed by the write before anything else can run',
    went?.state === 'lost' && order.join(', ') === 'asked, written, the next turn', order.join(', '))

  // a send of this swap begins while the store is reading the list again
  let sending = false
  const whenCalled = sending
  hooks.read = (k) => { if (k === KEY) sending = true }
  const during = await xlog.updateXSwap('btc', txidOf('c during'), { state: 'lost' }, session, { unless: () => sending })
  hooks.read = null
  check('C3 a send that begins after the update was called, while the list is being read again, still cancels it: the question is put after that read, where one put before the call would have heard "no"',
    whenCalled === false && sending === true && during === null && stateOf('c during') === 'sent', `row ${stateOf('c during')}`)

  let idle = 0
  const count = { unless: () => { idle++; return false } }
  const noRow = await xlog.updateXSwap('btc', txidOf('c no such row'), { state: 'lost' }, session, count)
  const noMove = await xlog.updateXSwap('btc', txidOf('c seen'), { state: 'lost' }, session, count)
  const noChange = await xlog.updateXSwap('btc', txidOf('c same'), { state: 'sent' }, session, count)
  const idleAfter = idle
  const note = await xlog.updateXSwap('btc', txidOf('c note'), { unseenAt: T0 + 1 }, session, count)
  check('C4 it is asked only when a write would follow (not for a missing row, a move the table refuses or a change that changes nothing), and for a note as for a move',
    noRow === null && noMove === null && noChange === null && idleAfter === 0 && note?.unseenAt === T0 + 1 && idle === 1, `${idleAfter} idle, ${idle} in all`)

  const blob = (await landed(), store.get(KEY))
  const boom = await rejects(() => xlog.updateXSwap('btc', txidOf('c throws'), { state: 'lost' }, session, { unless: () => { throw new Error('could not tell') } }))
  await landed()
  check('C5 if it throws, nothing is written and the caller hears of it', boom instanceof Error && boom.message === 'could not tell' && stateOf('c throws') === 'sent' && store.get(KEY) === blob)
})

console.log('--- D. reopenXSwap ---')
await group('D', async () => {
  const session = await fresh()
  const lostRow = stored('d lost', { state: 'lost', unseenAt: T0 + 7, shown: true })
  await put([lostRow, ...STATES.filter((s) => s !== 'lost').map((state) => stored(`d ${state}`, { state, ...(carriesOut(state) && { outId: txidOf('d out') }), ...(carriesRefund(state) && { refundId: txidOf('d refund') }) })),
    stored('d lost for good', { state: 'lost', final: true })])
  let told = 0
  const off = xlog.onXSwapsChange(() => told++)
  const ok = await xlog.reopenXSwap('btc', txidOf('d lost'), session)
  off()
  const now = xlog.findXSwap('btc', txidOf('d lost'))
  const disk = (await onDisk()).list.find((r) => r.txid === txidOf('d lost'))
  check('D1 a lost row is put back to `sent`: true, the row is unfinished and followed again, what was signed is untouched, and the first "never seen" a writer left on it is gone, from storage too, so the count toward `lost` starts again',
    ok === true && told === 1 && now.state === 'sent' && !('unseenAt' in now) && now.shown === true && sameSigned(now, lostRow) && disk.state === 'sent' && !('unseenAt' in disk) && sameSigned(disk, lostRow) &&
      xlog.unfinishedXSwaps().some((r) => r.txid === now.txid) && xlog.followedXSwaps().some((r) => r.txid === now.txid), brief(now))
  const blob = store.get(KEY)
  const refused = []
  for (const state of STATES.filter((s) => s !== 'lost')) if ((await xlog.reopenXSwap('btc', txidOf(`d ${state}`), session)) !== false || stateOf(`d ${state}`) !== state) refused.push(state)
  const forGood = await xlog.reopenXSwap('btc', txidOf('d lost for good'), session)
  const twice = await xlog.reopenXSwap('btc', txidOf('d lost'), session)
  const nobody = await xlog.reopenXSwap('btc', txidOf('d nobody'), session)
  const elsewhere = await xlog.reopenXSwap('doge', txidOf('d lost for good'), session)
  await landed()
  check('D2 nothing else is reopened: a row in each of the other eight states, a lost row marked final, a row already reopened, a transaction with no row and the same id under another coin all resolve false, and storage is not written',
    refused.length === 0 && forGood === false && twice === false && nobody === false && elsewhere === false && stateOf('d lost for good') === 'lost' && store.get(KEY) === blob, `reopened: ${[...refused, forGood && 'final', twice && 'twice', nobody && 'no row', elsewhere && 'other coin'].filter(Boolean).join() || 'none'}`)
  const note = await xlog.updateXSwap('btc', txidOf('d lost'), { unseenAt: T0 + 99 }, session)
  const lostAgain = await xlog.updateXSwap('btc', txidOf('d lost'), { state: 'lost' }, session)
  const reopenedAgain = await xlog.reopenXSwap('btc', txidOf('d lost'), session)
  check('D3 a reopened row is a sent row like any other: it takes the note again, can be marked lost again, and reopened again', note?.unseenAt === T0 + 99 && lostAgain?.state === 'lost' && lostAgain.unseenAt === undefined && reopenedAgain === true && stateOf('d lost') === 'sent')

  await fresh()
  const old = sec.storeSession()
  await put([stored('d late', { state: 'lost' })])
  sec.lockSecureStore()
  await sec.unlockSecureStore(MN)
  const late = await xlog.reopenXSwap('btc', txidOf('d late'), old)
  const lateNote = await xlog.updateXSwap('btc', txidOf('d late'), { final: true }, old)
  const racing = xlog.reopenXSwap('btc', txidOf('d late'), sec.storeSession())
  sec.lockSecureStore()
  await sec.unlockSecureStore(MN)
  const caught = await racing
  check('D4 a reopen that began under an earlier unlock writes nothing, nor does a note from then, nor a reopen caught by a lock while it reads', late === false && lateNote === null && caught === false && brief(xlog.findXSwap('btc', txidOf('d late'))) === 'lost' && same((await onDisk()).list, [stored('d late', { state: 'lost' })]))

  // the one way back to `sent`, with one caller
  const files = []
  const walk = (dir) => { for (const f of readdirSync(dir)) { const p = join(dir, f); if (statSync(p).isDirectory()) walk(p); else if (/\.tsx?$/.test(f)) files.push(p) } }
  walk('src')
  const calling = files.filter((f) => /\breopenXSwap\s*\(/.test(bare(readFileSync(f, 'utf8')))).map((f) => f.split('\\').join('/')).sort()
  check('D5 no status answer puts a row back to `sent` (A1: none of the eight other states moves there), and of all the wallet\'s modules only xswap.ts, which sends, may call reopenXSwap',
    STATES.every((s) => !MAY[s].includes('sent')) && files.length > 50 && calling.includes('src/lib/xswaplog.ts') && calling.every((f) => f === 'src/lib/xswaplog.ts' || f === 'src/lib/xswap.ts'), `${files.length} files read; in: ${calling.join(', ')}`)
})

console.log('--- E. followed rows, and pruning ---')
await group('E', async () => {
  await fresh()
  const rows = [...STATES.map((state, i) => stored(`e ${state}`, { state, ts: T0 + i, ...(carriesOut(state) && { outId: txidOf('e out') }), ...(carriesRefund(state) && { refundId: txidOf('e refund') }) })),
    stored('e lost for good', { state: 'lost', final: true, ts: T0 + 20 }), stored('e none for good', { state: 'none', final: true, ts: T0 + 21 })]
  await put(rows)
  const followed = xlog.followedXSwaps()
  const unfinished = xlog.unfinishedXSwaps()
  check('E1 the status check follows the unfinished rows and a lost or none row not yet final, newest first: six of these eleven; the two marked final and the paid, refunded and part rows are not followed',
    followed.map((r) => r.state).join() === 'lost,none,paying,swapping,seen,sent' && followed.every((r) => r.final === undefined) && followed.every((r, i) => i === 0 || followed[i - 1].ts > r.ts), followed.map((r) => r.state).join())
  check('E1b what the screens call unfinished and finished is as it was: four unfinished rows, and lost and none are endings', unfinished.map((r) => r.state).join() === 'paying,swapping,seen,sent' &&
    ['paid', 'refunded', 'part', 'none', 'lost'].every((s) => xlog.xswapFinished(s) === true) && ['sent', 'seen', 'swapping', 'paying'].every((s) => xlog.xswapFinished(s) === false) && xlog.xswaps().length === 11)
  followed[0].state = 'paid'
  check('E1c a caller gets copies: changing one changes nothing here', xlog.followedXSwaps()[0].state === 'lost')

  const KEEP = xlog.XSWAP_KEEP
  await fresh()
  const s2 = sec.storeSession()
  const END = ['paid', 'refunded', 'part', 'lost', 'none']
  const settled = Array.from({ length: KEEP + 20 }, (_, i) => stored(`e settled ${i}`, { ts: T0 - 100_000 + i, state: END[i % 5], ...(i % 5 >= 3 && { final: true }), ...(carriesOut(END[i % 5]) && { outId: txidOf(`e o ${i}`) }), ...(carriesRefund(END[i % 5]) && { refundId: txidOf(`e r ${i}`) }) }))
  const OLD = ['sent', 'seen', 'swapping', 'paying', 'lost', 'none', 'lost', 'none', 'sent', 'paying']
  const old = OLD.map((state, i) => stored(`e old ${i}`, { ts: T0 - 900_000_000 + i, state }))
  await put([...settled, ...old])
  xlog.recordXSwap(record('e newest', { ts: T0 }), s2)
  const kept = (await onDisk()).list
  const keptIds = new Set(kept.map((r) => r.txid))
  const room = KEEP - old.length - 1
  const newestSettled = settled.slice(-room).map((r) => r.txid).sort().join()
  check(`E2 pruning never drops a followed row: ten rows older than ${KEEP + 20} settled ones (six unfinished, two lost and two none not yet final) are all kept, with the new one, and the settled rows (paid, refunded, part, and lost or none marked final) fill what is left of ${KEEP}, newest first`,
    KEEP === 100 && kept.length === KEEP && old.every((r) => keptIds.has(r.txid)) && keptIds.has(txidOf('e newest')) && kept.filter((r) => settled.some((s) => s.txid === r.txid)).map((r) => r.txid).sort().join() === newestSettled &&
      settled.slice(0, settled.length - room).every((r) => !keptIds.has(r.txid)) && settled.slice(0, settled.length - room).some((r) => r.final === true), `${kept.length} kept, ${old.filter((r) => keptIds.has(r.txid)).length} of 10 old followed`)
  check('E2b ...and what is written is newest first', kept.every((r, i) => i === 0 || kept[i - 1].ts >= r.ts))

  await fresh()
  const s3 = sec.storeSession()
  const many = Array.from({ length: KEEP + 5 }, (_, i) => stored(`e many ${i}`, { ts: T0 - 5_000_000 + i, state: i % 2 === 0 ? 'lost' : 'none' }))
  const paid = Array.from({ length: 3 }, (_, i) => stored(`e paid ${i}`, { ts: T0 - 10 + i, state: 'paid', outId: txidOf(`e paid out ${i}`) }))
  await put([...many, ...paid])
  xlog.recordXSwap(record('e one more', { ts: T0 }), s3)
  const all = (await onDisk()).list
  check(`E3 followed rows are kept even when they alone are more than ${KEEP}: ${KEEP + 5} lost and none rows not yet final all stay, with the new one, and the three paid rows, though newer, get no room`,
    all.length === KEEP + 6 && many.every((m) => all.some((r) => r.txid === m.txid)) && !paid.some((p) => all.some((r) => r.txid === p.txid)), `${all.length} kept`)
})

console.log('--- F. rows this build can\'t read ---')
await group('F', async () => {
  const session = await fresh()
  // written by a build that knows more: another coin to arrive, another state, another coin to swap from, an id of another kind
  const strange = [
    { ...stored('f coin'), to: 'xmr', toAddress: '4'.repeat(95), state: 'swapping', extra: { kept: ['as', 'it', 'is'], n: 1 } },
    { ...stored('f state'), state: 'dormant', since: T0 },
    { ...stored('f from'), from: 'bch', vault: `madeup:${'q'.repeat(42)}` },
    { from: 'sol', txid: base58ish('f id of another kind'), ts: T0, state: 'sent', amount: '5' },
    { ...stored('f caps'), txid: txidOf('f caps').toUpperCase() },
  ]
  const good = [stored('f a', { ts: T0 + 4 }), stored('f b', { state: 'lost', ts: T0 + 3 }), stored('f c', { ts: T0 + 2 }), stored('f d', { state: 'swapping', ts: T0 + 1 })]
  await put([strange[0], good[0], strange[1], good[1], strange[2], strange[3], good[2], strange[4], good[3]])
  const keyOfStrange = (r) => [r.from, r.txid]
  check('F1 a row this build can\'t read is neither shown nor followed, and findXSwap has no record of it, but the wallet can tell it is there: xswapUnreadable says so for each of the five (an id in capitals asked for either way), and for no row it can read or never had',
    xlog.xswaps().length === 4 && xlog.followedXSwaps().length === 4 && strange.every((r) => xlog.findXSwap(r.from, r.txid) === undefined && xlog.xswapUnreadable(...keyOfStrange(r)) === true) &&
      xlog.xswapUnreadable('btc', txidOf('f caps')) === true && xlog.xswapUnreadable('btc', txidOf('f state').toUpperCase()) === true && good.every((r) => xlog.xswapUnreadable('btc', r.txid) === false) &&
      xlog.xswapUnreadable('btc', txidOf('f nobody')) === false && xlog.xswapUnreadable('ltc', txidOf('f state')) === false && xlog.xswapUnreadable('sol', strange[3].txid.toLowerCase()) === false && xlog.xswapUnreadable(5, null) === false,
    `${xlog.xswaps().length} shown; unreadable: ${strange.map((r) => xlog.xswapUnreadable(r.from, r.txid)).join()}`)
  const carriedOk = async (label, readable) => {
    const list = (await onDisk()).list
    const tail = list.slice(-strange.length)
    const ok = list.length === readable + strange.length && same(tail, strange) && list.slice(0, readable).every((r) => r.from === 'btc' && /^[0-9a-f]{64}$/.test(r.txid) && STATES.includes(r.state))
    return ok ? null : `${label}: ${list.length} rows, ${tail.filter((r, i) => same(r, strange[i])).length} of ${strange.length} carried as they were`
  }
  const lostOn = []
  const note = async (label, readable) => { const bad = await carriedOk(label, readable); if (bad !== null) lostOn.push(bad) }
  xlog.recordXSwap(record('f new', { ts: T0 + 9 }), session)
  await note('a new record', 5)
  await xlog.updateXSwap('btc', txidOf('f a'), { state: 'seen' }, session)
  await note('a move', 5)
  await xlog.updateXSwap('btc', txidOf('f a'), { shown: true }, session)
  await note('a note', 5)
  await xlog.reopenXSwap('btc', txidOf('f b'), session)
  await note('a reopen', 5)
  await xlog.dropXSwap('btc', txidOf('f c'), session)
  await note('a drop', 4)
  sec.lockSecureStore()
  await sec.unlockSecureStore(MN)
  await xlog.updateXSwap('btc', txidOf('f d'), { state: 'paying' }, sec.storeSession())
  await note('a write after a lock and unlock', 4)
  check('F2 every write carries them: after a new record, a move, a note, a reopen, a drop, and a write after a lock and unlock, storage holds this build\'s own rows first and then all five rows it can\'t read, each exactly as it was stored, fields it has never heard of included',
    lostOn.length === 0 && stateOf('f a') === 'seen' && stateOf('f b') === 'sent' && stateOf('f c') === undefined && stateOf('f d') === 'paying', lostOn.join(' | '))

  const s2 = sec.storeSession()
  const inTheWay = []
  for (const r of strange.filter((x) => x.from === 'btc')) {
    const e = thrown(() => xlog.recordXSwap(record('f over', { txid: r.txid.toLowerCase(), ts: T0 + 50 }), s2))
    const moved = await xlog.updateXSwap('btc', r.txid, { state: 'seen' }, s2)
    const reopened = await xlog.reopenXSwap('btc', r.txid, s2)
    await xlog.dropXSwap('btc', r.txid, s2)
    if (!(e instanceof Error) || e.message !== xlog.XSWAP_UNREADABLE || moved !== null || reopened !== false || xlog.findXSwap('btc', r.txid) !== undefined) inTheWay.push(`${r.txid.slice(0, 6)}: ${e instanceof Error ? e.message : 'recorded'}`)
  }
  check('F3 a transaction whose row this build can\'t read is never recorded over: recordXSwap throws for each, with words that send the user to reload or update and claim nothing about what was sent, an update, a reopen and a drop do nothing, and the five rows are still as they were',
    inTheWay.length === 0 && (await carriedOk('after the refusals', 4)) === null && typeof xlog.XSWAP_UNREADABLE === 'string' && /Reload this window; if this stays, update the wallet\.$/.test(xlog.XSWAP_UNREADABLE) &&
      !/nothing was sent/i.test(xlog.XSWAP_UNREADABLE) && !JARGON.test(xlog.XSWAP_UNREADABLE), inTheWay.join(' | '))

  // the other build writes rows this one CAN read for two of those transactions
  const KEEP = xlog.XSWAP_KEEP
  await fresh()
  const s3 = sec.storeSession()
  const first = { ...stored('f both 1'), state: 'dormant' }
  const second = { ...stored('f both 2'), state: 'dormant' }
  const caps = { ...stored('f both 3'), txid: txidOf('f both 3').toUpperCase() }
  const twice = [{ ...stored('f twice'), state: 'dormant', n: 1 }, { ...stored('f twice'), state: 'asleep', n: 2 }]
  await put([first, stored('f both 1', { state: 'seen' }), stored('f both 2', { state: 'swapping' }), second, caps, stored('f both 3', { state: 'paying' }), ...twice])
  const seenNow = [stateOf('f both 1'), stateOf('f both 2'), stateOf('f both 3')]
  const unreadable = ['f both 1', 'f both 2', 'f both 3'].map((l) => xlog.xswapUnreadable('btc', txidOf(l)))
  xlog.recordXSwap(record('f after'), s3)
  const merged = (await onDisk()).list
  check('F4 a row this build can read stands in place of one it can\'t for the same transaction, whichever came first in the list and however the id was capitalised: the readable three are shown and not reported unreadable, and after a write storage holds one row for each; of two unreadable rows for one transaction the first is the one carried',
    seenNow.join() === 'seen,swapping,paying' && unreadable.every((u) => u === false) && xlog.xswapUnreadable('btc', txidOf('f twice')) === true && merged.length === 5 &&
      ['f both 1', 'f both 2', 'f both 3'].every((l) => merged.filter((r) => r.txid.toLowerCase() === txidOf(l)).length === 1) && same(merged[merged.length - 1], twice[0]) && !merged.some((r) => r.state === 'asleep'),
    `${seenNow.join()} | ${merged.map((r) => r.state).join()}`)

  await fresh()
  const s4 = sec.storeSession()
  const id = txidOf('f rubbish')
  const rubbish = [null, 'x', 7, [], {}, { from: 'btc' }, { txid: id }, { from: 'BTC', txid: id, state: 'sent' }, { from: 'btc', txid: 'not/an id' }, { from: 'btc', txid: '' }, { from: 'b'.repeat(33), txid: id }, { from: 'btc', txid: 'a'.repeat(129) }, { from: 5, txid: id }, { from: 'btc', txid: 5 },
    { from: 'btc ', txid: id }, [['from', 'btc'], ['txid', id]]]
  const keepThis = { ...stored('f kept beside rubbish'), state: 'dormant' }
  await put([...rubbish, keepThis])
  xlog.recordXSwap(record('f beside rubbish'), s4)
  const cleaned = (await onDisk()).list
  check(`F5 an entry with no coin and transaction id that read is dropped at the next write, as before: of ${rubbish.length} such entries (no object, no id, an id or a coin of impossible shape or length) none is carried, and the unreadable row beside them is`,
    cleaned.length === 2 && cleaned[0].txid === txidOf('f beside rubbish') && same(cleaned[1], keepThis), big(cleaned.map((r) => r?.txid?.slice?.(0, 6) ?? r)))

  await fresh()
  const s5 = sec.storeSession()
  const END = ['paid', 'refunded', 'part']
  const full = Array.from({ length: KEEP + 10 }, (_, i) => stored(`f full ${i}`, { ts: T0 - 50_000 + i, state: END[i % 3], ...(carriesOut(END[i % 3]) && { outId: txidOf(`f o ${i}`) }), ...(carriesRefund(END[i % 3]) && { refundId: txidOf(`f r ${i}`) }) }))
  const thirty = Array.from({ length: 30 }, (_, i) => ({ ...stored(`f thirty ${i}`), state: 'dormant', i }))
  await put([...thirty.slice(0, 15), ...full, ...thirty.slice(15)])
  xlog.recordXSwap(record('f full new'), s5)
  const outside = (await onDisk()).list
  check(`F6 the rows it can't read are outside the limit: with ${KEEP + 10} settled rows of its own and 30 it can't read, a write keeps ${KEEP} of its own and all 30 of the others, after them and in their stored order`,
    outside.length === KEEP + 30 && same(outside.slice(KEEP), thirty) && outside.slice(0, KEEP).every((r) => r.state !== 'dormant') && outside[0].txid === txidOf('f full new'), `${outside.length} rows`)

  await fresh()
  const s6 = sec.storeSession()
  const flood = Array.from({ length: 130 }, (_, i) => ({ ...stored(`f flood ${i}`), state: 'dormant', i }))
  await put([stored('f one of ours'), ...flood])
  const told = [xlog.xswapUnreadable('btc', flood[99].txid), xlog.xswapUnreadable('btc', flood[100].txid)]
  xlog.recordXSwap(record('f flood new'), s6)
  const capped = (await onDisk()).list
  check('F7 ...and a hundred at most: of 130 rows it can\'t read the first hundred in stored order are carried and the rest are let go, at the next write',
    capped.length === 102 && same(capped.slice(2), flood.slice(0, 100)) && told[0] === true && told[1] === false, `${capped.length} rows; ${told.join()}`)

  // whatever storage holds, reading it never throws, and a writer throws nothing but its own two refusals
  const s7 = await fresh()
  const ok = stored('f odd')
  const odd = [null, 0, 'x', [], [ok], { v: 1 }, { v: 1, list: null }, { v: 1, list: {} }, { v: 1, list: { length: 3 } }, { v: 2 }, { v: 2, list: 'x' }, { v: 2, list: [null, ok, { ...ok, state: 'dormant' }] },
    { v: 1, list: [null, 1, 'a', [], {}, ok] },
    { v: 1, list: [{ ...ok, to: '__proto__' }, { ...ok, to: 'constructor' }, { ...ok, state: 'constructor' }, { ...ok, state: '__proto__' }, { ...ok, from: 'toString' }, { ...ok, from: '__proto__' }, { from: 'constructor', txid: 'constructor' }] },
    { v: 1, list: [{ ...ok, ts: 1e308 }, { ...ok, ts: -1 }, { ...ok, amount: 5 }, { ...ok, amount: '9'.repeat(31) }, { ...ok, unseenAt: {} }, { ...ok, final: 'yes' }, { ...ok, shown: [] }] },
    { v: 1, list: [{ ...ok, toAddress: 'x'.repeat(100_000) }, { ...ok, memo: '=:\u202e' }, { ...ok, outId: {} }, { ...ok, refundId: 'zz' }] },
    { v: 1, list: Array.from({ length: 2000 }, (_, i) => ({ ...ok, txid: i.toString(16).padStart(64, '0'), state: i % 2 === 0 ? 'dormant' : 'swapping' })) },
    { v: 1, list: [ok, ok, { ...ok, state: 'paid' }, { ...ok, state: 'dormant' }] }]
  const threw = []
  for (const [i, value] of odd.entries()) {
    sec.secureSet('xswaps', value)
    try {
      xlog.xswaps()
      xlog.xswapsFor('btc')
      xlog.unfinishedXSwaps()
      xlog.followedXSwaps()
      xlog.findXSwap('btc', ok.txid)
      xlog.findXSwap('zz', 5)
      xlog.xswapUnreadable('btc', ok.txid)
      xlog.xswapUnreadable({}, [])
      xlog.xswapsWritable()
      xlog.xswapsRevision()
      const e = thrown(() => xlog.recordXSwap(record(`f odd new ${i}`), s7))
      if (e !== null && e.message !== xlog.XSWAPS_NEWER && e.message !== xlog.XSWAP_UNREADABLE) throw e
      await xlog.updateXSwap('btc', ok.txid, { state: 'paying' }, s7)
      await xlog.updateXSwap('btc', ok.txid, { shown: true, unseenAt: null, final: true }, s7)
      await xlog.reopenXSwap('btc', ok.txid, s7)
      await xlog.dropXSwap('btc', ok.txid, s7)
      await xlog.syncXSwaps()
    } catch (e) {
      threw.push(`value ${i}: ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`)
    }
  }
  check(`F8 whatever storage holds under the list's name (${odd.length} values: no list, a list of rubbish, names of built-in properties as coin and state, impossible figures, 2,000 rows of which half can't be read), no reader throws, and a writer throws nothing but its own two refusals`, threw.length === 0, threw.slice(0, 3).join(' | '))
})

console.log('--- G. a list a newer version wrote ---')
await group('G', async () => {
  await fresh()
  const WORDS = 'Your swaps were saved by a newer version of the wallet. Reload this window; if this stays, update the wallet.'
  const newer = [stored('g sent', { ts: T0 + 3 }), stored('g lost', { state: 'lost', ts: T0 + 2 }), stored('g paying', { state: 'paying', ts: T0 + 1 }), { ...stored('g strange'), state: 'dormant' }]
  check('G0 with nothing stored the list can be written, and while the wallet is locked the question is the lock\'s, not this one\'s', xlog.xswapsWritable() === true && (sec.lockSecureStore(), xlog.xswapsWritable()) === true && (await sec.unlockSecureStore(MN), true))
  const s1 = sec.storeSession()
  await put(newer, 2)
  check('G1 a list marked v 2 is shown as far as this build can read it (three rows, the lost one followed, one more reported as unreadable), and xswapsWritable() is false',
    xlog.xswapsWritable() === false && xlog.xswaps().map((r) => r.state).join() === 'sent,lost,paying' && xlog.followedXSwaps().length === 3 && xlog.findXSwap('btc', txidOf('g lost'))?.state === 'lost' && xlog.xswapUnreadable('btc', txidOf('g strange')) === true,
    `${xlog.xswapsWritable()} ${xlog.xswaps().map((r) => r.state).join()}`)
  const blob = store.get(KEY)
  let told = 0
  const off = xlog.onXSwapsChange(() => told++)
  const recordNew = thrown(() => xlog.recordXSwap(record('g new'), s1))
  const recordSame = thrown(() => xlog.recordXSwap(record('g sent'), s1))
  const move = await xlog.updateXSwap('btc', txidOf('g sent'), { state: 'seen' }, s1)
  const noteOnly = await xlog.updateXSwap('btc', txidOf('g sent'), { unseenAt: T0 + 5 }, s1)
  const reopen = await xlog.reopenXSwap('btc', txidOf('g lost'), s1)
  await xlog.dropXSwap('btc', txidOf('g sent'), s1)
  await landed()
  off()
  const disk = await onDisk()
  check('G2 ...and nothing is written to it by anyone: a new record and a record of a row it holds both throw, a move, a note and a reopen resolve null, null and false, a drop does nothing, no screen is told of a change, and storage holds the same bytes, still v 2',
    recordNew instanceof Error && recordNew.message === WORDS && recordSame instanceof Error && recordSame.message === WORDS && move === null && noteOnly === null && reopen === false && told === 0 && store.get(KEY) === blob && disk.v === 2 && same(disk.list, newer) &&
      stateOf('g sent') === 'sent' && stateOf('g lost') === 'lost' && xlog.findXSwap('btc', txidOf('g new')) === undefined, `${recordNew?.message} | ${big([move, noteOnly, reopen, told])}`)
  check('G3 the words are the ones decided, true whether another window runs newer code or a release was taken back, in plain words, and they claim nothing about what was sent', xlog.XSWAPS_NEWER === WORDS && !JARGON.test(WORDS) && !/nothing was sent/i.test(WORDS))
  const versions = []
  for (const v of [2, 3, 1.5, 1e9, Number.MAX_SAFE_INTEGER]) {
    await put([stored('g v')], v)
    if (xlog.xswapsWritable() !== false || xlog.xswaps().length !== 1 || !(thrown(() => xlog.recordXSwap(record('g v new'), sec.storeSession())) instanceof Error)) versions.push(String(v))
  }
  const unversioned = []
  for (const blob of [{ list: [stored('g v')] }, ...[0, -1, '2', '1', null, true].map((v) => ({ v, list: [stored('g v')] }))]) {
    await putBlob(blob)
    if (xlog.xswapsWritable() !== true || xlog.xswaps().length !== 0) unversioned.push(JSON.stringify(blob.v))
  }
  check('G4 any version number above 1 counts as newer; a list with no version number a build could have written (none, 0, a negative, text) reads as no record and can be written over, as it always did', versions.length === 0 && unversioned.length === 0, `not held as newer: ${versions.join() || 'none'}; not read as no record: ${unversioned.join() || 'none'}`)

  // This window still believes in the v 1 list it read; the newer build
  // writes meanwhile. Each writer is tried from that belief on its own, so
  // none is covered by another's re-read.
  const WRITERS = {
    'an update': (s) => xlog.updateXSwap('btc', txidOf('g stale'), { state: 'swapping' }, s),
    'a reopen': (s) => xlog.reopenXSwap('btc', txidOf('g stale lost'), s),
    'a drop': (s) => xlog.dropXSwap('btc', txidOf('g stale sent'), s),
  }
  const wroteOver = []
  for (const [name, act] of Object.entries(WRITERS)) {
    await put([stored('g stale'), stored('g stale lost', { state: 'lost' }), stored('g stale sent')])
    await landed()
    other.secureSet('xswaps', { v: 2, list: [stored('g stale', { state: 'seen' }), stored('g stale lost', { state: 'lost' }), stored('g stale sent')] })
    await other.securePersisted('xswaps')
    const believes = xlog.xswapsWritable()
    const kept2 = store.get(KEY)
    const got = await act(sec.storeSession())
    await landed()
    if (believes !== true || (got !== null && got !== false && got !== undefined) || store.get(KEY) !== kept2 || xlog.xswapsWritable() !== false || stateOf('g stale') !== 'seen') wroteOver.push(name)
  }
  check('G5 a window that read the list before the newer build wrote it finds out before it writes: an update, a reopen and a drop, each tried alone from that old belief, read storage again first and refuse', wroteOver.length === 0, `wrote, or never found out: ${wroteOver.join(', ') || 'none'}`)
  await put([stored('g stale', { state: 'seen' })], 1)
  const back = thrown(() => xlog.recordXSwap(record('g back'), sec.storeSession()))
  check('G6 once storage holds a v 1 list again, this build writes again', xlog.xswapsWritable() === true && back === null && (await onDisk()).list.length === 2 && (await onDisk()).v === 1)
})

console.log('--- H. two windows ---')
const loads = reach('src/lib/xswaplog.ts')
// Window B: its own copy of the record module AND of the store beneath it,
// on the same storage. (A second import of the record module alone would
// share this window's store, and so its memory.)
const windowDir = mkdtempSync(join(tmpdir(), 'kailah-xswaplog-'))
process.on('exit', () => rmSync(windowDir, { recursive: true, force: true }))
for (const f of loads) {
  mkdirSync(dirname(join(windowDir, f)), { recursive: true })
  copyFileSync(f, join(windowDir, f))
}
writeFileSync(join(windowDir, 'package.json'), '{ "type": "module" }\n')
symlinkSync(resolve('node_modules'), join(windowDir, 'node_modules'), 'dir')
const secB = await import(pathToFileURL(join(windowDir, 'src/lib/securestore.ts')).href)
const xlogB = await import(pathToFileURL(join(windowDir, 'src/lib/xswaplog.ts')).href)
const landedB = () => secB.securePersisted('xswaps')
const both = async () => {
  secB.lockSecureStore()
  const session = await fresh()
  await secB.unlockSecureStore(MN)
  return { a: session, b: secB.storeSession() }
}
const diskStates = async () => {
  await landed()
  await landedB()
  await other.refreshSecure('xswaps')
  return Object.fromEntries((other.secureGet('xswaps')?.list ?? []).map((r) => [r.txid, r.state]))
}
await group('H', async () => {
  let s = await both()
  check('H0 the second window is a second copy of the module with a store of its own', xlogB !== xlog && secB !== sec && typeof xlogB.updateXSwap === 'function' && xlogB.xswaps().length === 0)

  // one window alone: a swap recorded while a status update is reading the list again
  await put([stored('h old')])
  let once = false
  hooks.read = (k) => { if (k === KEY && !once) { once = true; xlog.recordXSwap(record('h during', { ts: T0 + 1 }), s.a) } }
  const step = await xlog.updateXSwap('btc', txidOf('h old'), { state: 'seen' }, s.a)
  hooks.read = null
  const d0 = await diskStates()
  check('H1 one window: a swap recorded while a status update was reading the list again is still there afterwards, in storage and in memory, beside the step (the update reads once more when a write of its own window crossed the read)',
    once && step?.state === 'seen' && d0[txidOf('h during')] === 'sent' && d0[txidOf('h old')] === 'seen' && stateOf('h during') === 'sent', `in storage: ${Object.values(d0).join()}`)

  // Writes that don't cross: each window reads storage again before it
  // changes anything. Each of this window's three writers is tried alone
  // after the other window's step, note and new row, none of which it has
  // read, so no writer is covered by another's re-read.
  const IN_TURN = {
    'an update': { act: (sa) => xlog.updateXSwap('btc', txidOf('h x'), { state: 'swapping' }, sa), leaves: 'swapping, lost, sent unseen +60' },
    'a reopen': { act: (sa) => xlog.reopenXSwap('btc', txidOf('h y'), sa), leaves: 'seen, sent, sent unseen +60' },
    'a drop': { act: (sa) => xlog.dropXSwap('btc', txidOf('h z'), sa), leaves: 'seen, lost, undefined' },
  }
  const lostInTurn = []
  for (const [name, { act, leaves }] of Object.entries(IN_TURN)) {
    s = await both()
    xlog.recordXSwap(record('h x', { ts: T0 + 1 }), s.a)
    xlog.recordXSwap(record('h z', { ts: T0 + 2 }), s.a)
    await landed()
    await xlogB.updateXSwap('btc', txidOf('h x'), { state: 'seen' }, s.b)
    await xlogB.updateXSwap('btc', txidOf('h z'), { unseenAt: T0 + 60 }, s.b)
    await xlogB.syncXSwaps()
    xlogB.recordXSwap(record('h y', { ts: T0 + 3, state: 'lost' }), s.b)
    await landedB()
    const believed = ['h x', 'h y', 'h z'].map((l) => brief(xlog.findXSwap('btc', txidOf(l)))).join(', ')
    await act(s.a)
    await landed()
    await other.refreshSecure('xswaps')
    const inStorage = ['h x', 'h y', 'h z'].map((l) => brief(other.secureGet('xswaps').list.find((r) => r.txid === txidOf(l)))).join(', ')
    await xlogB.syncXSwaps()
    const otherReads = ['h x', 'h y', 'h z'].map((l) => brief(xlogB.findXSwap('btc', txidOf(l)))).join(', ')
    if (believed !== 'sent, undefined, sent' || inStorage !== leaves || otherReads !== leaves) lostInTurn.push(`${name}: believed ${believed}; in storage ${inStorage}; the other window reads ${otherReads}`)
  }
  check('H2 two windows writing in turn lose nothing: this window had read none of the other\'s step, note or new row, and its update, its reopen and its drop, each tried alone, are still built on all three, since each reads storage again first; the other window then reads the result',
    lostInTurn.length === 0, lostInTurn.join(' | '))

  // writes that cross. No lock across windows in this version: the later write wins whole.
  s = await both()
  xlog.recordXSwap(record('h older', { ts: T0 + 1 }), s.a)
  await landed()
  await xlogB.syncXSwaps()
  const paused = holdNextWrite()
  const bStep = xlogB.updateXSwap('btc', txidOf('h older'), { state: 'seen' }, s.b)
  await paused.reached // window B has read the list and made its change; its new copy has not reached storage
  await xlog.syncXSwaps()
  xlog.recordXSwap(record('h new swap', { ts: T0 + 2 }), s.a)
  const saidStored = await xlog.xswapsStored()
  await xlog.syncXSwaps()
  const confirmed = stateOf('h new swap')
  await other.refreshSecure('xswaps')
  const between = Object.fromEntries(other.secureGet('xswaps').list.map((r) => [r.txid, r.state]))
  paused.release()
  await bStep
  const d2 = await diskStates()
  await xlog.syncXSwaps()
  const gone = xlog.findXSwap('btc', txidOf('h new swap'))
  check('H3 KNOWN LIMIT, kept in view: when another window\'s status write crosses a new record (it read the list before the record, and its copy reached storage after), the new row is lost though it had been stored and read back, and the other window\'s step stands. The wallet takes no lock across windows in this version',
    saidStored === true && confirmed === 'sent' && same(between, { [txidOf('h new swap')]: 'sent', [txidOf('h older')]: 'sent' }) && same(d2, { [txidOf('h older')]: 'seen' }) && gone === undefined, `in storage before the other window's copy landed: ${Object.values(between).join()}; after: ${Object.values(d2).join()}`)
  const putBack = thrown(() => xlog.recordXSwap(record('h new swap', { ts: T0 + 2 }), s.a))
  const d3 = await diskStates()
  await xlogB.syncXSwaps()
  check('H3b ...and the row can be put back: the same record again is taken (sendXSwap does this from the in-flight ledger\'s entry for the swap), after which both windows hold both rows',
    putBack === null && same(d3, { [txidOf('h new swap')]: 'sent', [txidOf('h older')]: 'seen' }) && xlogB.findXSwap('btc', txidOf('h new swap'))?.state === 'sent' && xlog.xswapUnreadable('btc', txidOf('h new swap')) === false, `in storage: ${Object.values(d3).join()}`)

  s = await both()
  xlog.recordXSwap(record('h followed', { ts: T0 + 1 }), s.a)
  await landed()
  await xlogB.syncXSwaps()
  const paused2 = holdNextWrite()
  xlog.recordXSwap(record('h second swap', { ts: T0 + 2 }), s.a) // this window's copy, built before the other's step, waits
  await paused2.reached
  const bStep2 = await xlogB.updateXSwap('btc', txidOf('h followed'), { state: 'seen' }, s.b)
  const bNote2 = await xlogB.updateXSwap('btc', txidOf('h followed'), { shown: true }, s.b)
  await landedB()
  paused2.release()
  const d4 = await diskStates()
  const askedAgain = await xlogB.updateXSwap('btc', txidOf('h followed'), { state: 'seen', shown: true }, s.b)
  const d5 = await diskStates()
  check('H4 the same crossing the other way loses a status step and a note, and those are only asked for again: the other window\'s "seen" and "shown" are covered by this window\'s late copy, its next check finds the row `sent`, makes the move again, and both rows are there',
    bStep2?.state === 'seen' && bNote2?.shown === true && same(d4, { [txidOf('h second swap')]: 'sent', [txidOf('h followed')]: 'sent' }) && askedAgain?.state === 'seen' && askedAgain.shown === true &&
      same(d5, { [txidOf('h second swap')]: 'sent', [txidOf('h followed')]: 'seen' }), `in storage after the late copy: ${Object.values(d4).join()}; after the next check: ${Object.values(d5).join()}`)
  secB.lockSecureStore()
})

// A window whose write the browser refused (quota full) kept its own copy of
// the list for good: the store reads storage again for such a window only
// for a name with a merge, and the list had none. It never saw a row another
// window wrote after that, and its next write that landed erased the row: a
// swap recorded meanwhile left the list, and the status check stopped
// following it (2026-12-16). The list now registers one (mergeXSwaps). This
// window's writes are refused for a while; window B's land; `other` writes
// what another build would.
await group('H5', async () => {
  const realSetItem = globalThis.localStorage.setItem
  /** `act` in this window with the browser refusing to store the list: true when its write was refused */
  const refusedHere = async (act) => {
    globalThis.localStorage.setItem = (k, v) => {
      if (k === KEY) throw new Error('QuotaExceededError')
      store.set(k, String(v))
    }
    try {
      await act()
      return (await landed()) === false
    } finally {
      globalThis.localStorage.setItem = realSetItem
    }
  }
  /** what storage holds once both windows' writes have settled */
  const disk = async () => {
    await landed()
    await landedB()
    await other.refreshSecure('xswaps')
    return other.secureGet('xswaps')
  }
  const rowIn = (list, label) => brief((Array.isArray(list) ? list : []).find((r) => r?.txid === txidOf(label)))
  const read = (mod, labels) => labels.map((l) => brief(mod.findXSwap('btc', txidOf(l)))).join(', ')
  /** another build writes the list in another window, built on what storage holds */
  const otherBuildWrites = async (value) => {
    await landed()
    await other.refreshSecure('xswaps')
    other.secureSet('xswaps', value)
    await other.securePersisted('xswaps')
  }

  let s = await both()
  const OUT = txidOf('h5 payout')
  const PAID = `paid ${OUT.slice(0, 6)}`
  const H5 = ['h5 x', 'h5 y', 'h5 v', 'h5 f', 'h5 z']
  xlog.recordXSwap(record('h5 x', { ts: T0 + 1 }), s.a)
  xlog.recordXSwap(record('h5 y', { ts: T0 + 2 }), s.a)
  xlog.recordXSwap(record('h5 v', { ts: T0 + 3 }), s.a)
  xlog.recordXSwap(record('h5 f', { ts: T0 + 4 }), s.a)
  await landed()
  await xlogB.syncXSwaps()
  const refused5 = await refusedHere(async () => {
    await xlog.updateXSwap('btc', txidOf('h5 x'), { state: 'seen' }, s.a)
    await xlog.updateXSwap('btc', txidOf('h5 y'), { state: 'seen' }, s.a)
    // the coin's data service shows this one's deposit, then a swap server shows its payout planned
    await xlog.updateXSwap('btc', txidOf('h5 v'), { shown: true }, s.a)
    await xlog.updateXSwap('btc', txidOf('h5 v'), { state: 'paying' }, s.a)
    // one swap server alone shows this one paid out
    await xlog.updateXSwap('btc', txidOf('h5 f'), { state: 'paid', outId: txidOf('h5 f payout') }, s.a)
  })
  // meanwhile the other window records a swap and moves three rows on; the
  // last it reads as finished with nothing paid, and later settles so for good
  await xlogB.syncXSwaps()
  xlogB.recordXSwap(record('h5 z', { ts: T0 + 5 }), s.b)
  await xlogB.updateXSwap('btc', txidOf('h5 y'), { state: 'paid', outId: OUT }, s.b)
  await xlogB.updateXSwap('btc', txidOf('h5 v'), { state: 'seen' }, s.b)
  await xlogB.updateXSwap('btc', txidOf('h5 f'), { state: 'none' }, s.b)
  await xlogB.updateXSwap('btc', txidOf('h5 f'), { final: true }, s.b)
  await landedB()
  // this window reads storage again, as its status check does before every write
  await xlog.syncXSwaps()
  const reads5 = read(xlog, H5)
  const unstored5 = (await xlog.xswapsStored()) === false
  // the browser has room again: this window's next step lands
  const step5 = await xlog.updateXSwap('btc', txidOf('h5 x'), { state: 'swapping' }, s.a)
  const stored5 = await xlog.xswapsStored()
  const disk5 = await disk()
  const onDisk5 = H5.map((l) => rowIn(disk5?.list, l)).join(', ')
  await xlogB.syncXSwaps()
  const readsB5 = read(xlogB, H5)
  check('H5 a window whose write the browser refused (quota full) still reads what another window stores, its own unsaved steps on top: it sees the swap the other window recorded meanwhile and that window\'s steps, and once storage takes its next write that swap is there, its own step is kept, and no row moves back (the other window\'s paid stands over this one\'s seen, this one\'s paying is taken onto the other\'s seen with its note that the deposit was shown, and a row the other window read as finished with nothing paid and then settled for good takes no step, not even a payout the table would take from `none`); the merged copy counts as unstored until then',
    refused5 && reads5 === `seen, ${PAID}, paying shown, none final, sent` && unstored5 && step5?.state === 'swapping' && stored5 === true && disk5?.v === 1 &&
      onDisk5 === `swapping, ${PAID}, paying shown, none final, sent` && readsB5 === onDisk5, `${refused5 ? '' : 'not refused; '}this window read ${reads5}; storage ${onDisk5}; the other window ${readsB5}`)

  s = await both()
  xlog.recordXSwap(record('h6 base', { ts: T0 }), s.a)
  await landed()
  await xlogB.syncXSwaps()
  const refused6 = await refusedHere(async () => {
    // two swaps this window records, which the browser won't store; the second moves on
    xlog.recordXSwap(record('h6 one', { ts: T0 + 5, expected: 533487101n }), s.a)
    xlog.recordXSwap(record('h6 two', { ts: T0 + 6, expected: 533487102n }), s.a)
    await xlog.updateXSwap('btc', txidOf('h6 two'), { state: 'swapping' }, s.a)
  })
  // the other window records the same two, with its own time and quote, and moves the first on
  const one6 = record('h6 one', { ts: T0 + 7, expected: 533487103n })
  const two6 = record('h6 two', { ts: T0 + 8, expected: 533487104n })
  await xlogB.syncXSwaps()
  xlogB.recordXSwap(one6, s.b)
  xlogB.recordXSwap(two6, s.b)
  await xlogB.updateXSwap('btc', txidOf('h6 one'), { state: 'seen' }, s.b)
  await landedB()
  // the browser has room again: this window's next write, a note on another row
  await xlog.updateXSwap('btc', txidOf('h6 base'), { shown: true }, s.a)
  const disk6 = await disk()
  const of6 = (label) => (Array.isArray(disk6?.list) ? disk6.list : []).filter((r) => r?.txid === txidOf(label))
  const theirs6 = (label, row) => of6(label).length === 1 && sameSigned(of6(label)[0], row)
  check('H6 the same swap recorded in both windows (this one\'s record refused) is one row on storage, at the reading further along by the table: the other window\'s seen stands over this one\'s sent, this one\'s swapping is taken onto the other\'s sent, and both rows keep the figures the other window stored, its time and quote included; this window reads the same',
    refused6 && rowIn(disk6?.list, 'h6 one') === 'seen' && rowIn(disk6?.list, 'h6 two') === 'swapping' && theirs6('h6 one', one6) && theirs6('h6 two', two6) &&
      rowIn(disk6?.list, 'h6 base') === 'sent shown' && disk6?.list?.length === 3 && stateOf('h6 one') === 'seen' && stateOf('h6 two') === 'swapping' && sameSigned(xlog.findXSwap('btc', txidOf('h6 two')), two6),
    `storage: ${['h6 one', 'h6 two'].map((l) => `${of6(l).length}x ${rowIn(disk6?.list, l)}`).join(', ')}; the other window's figures: ${theirs6('h6 one', one6)}, ${theirs6('h6 two', two6)}`)

  s = await both()
  const H6B = ['h6b shown there', 'h6b reopened there', 'h6b dropped there', 'h6b alone']
  xlog.recordXSwap(record('h6b shown there', { ts: T0 + 1 }), s.a)
  xlog.recordXSwap(record('h6b reopened there', { ts: T0 + 2, state: 'lost' }), s.a)
  xlog.recordXSwap(record('h6b dropped there', { ts: T0 + 3 }), s.a)
  xlog.recordXSwap(record('h6b alone', { ts: T0 + 4 }), s.a)
  await landed()
  await xlogB.syncXSwaps()
  const refused6b = await refusedHere(async () => {
    // this window's status check calls three swaps not found, and settles the one already so for good
    await xlog.updateXSwap('btc', txidOf('h6b shown there'), { state: 'lost' }, s.a)
    await xlog.updateXSwap('btc', txidOf('h6b reopened there'), { final: true }, s.a)
    await xlog.updateXSwap('btc', txidOf('h6b dropped there'), { state: 'lost' }, s.a)
    await xlog.updateXSwap('btc', txidOf('h6b alone'), { state: 'lost' }, s.a)
  })
  // in the other window the coin's data service shows the first deposit, a fresh review sends the second
  // again, and the third, whose first broadcast there was refused outright, is dropped: nothing went out
  await xlogB.updateXSwap('btc', txidOf('h6b shown there'), { shown: true }, s.b)
  const reopened6b = await xlogB.reopenXSwap('btc', txidOf('h6b reopened there'), s.b)
  await xlogB.dropXSwap('btc', txidOf('h6b dropped there'), s.b)
  await landedB()
  // the browser has room again: this window records a swap, reading storage first
  await xlog.syncXSwaps()
  xlog.recordXSwap(record('h6b next', { ts: T0 + 9 }), s.a)
  const disk6b = await disk()
  const onDisk6b = H6B.map((l) => rowIn(disk6b?.list, l)).join(', ')
  check('H6b ...except `lost`, which is read from what was missing: this window\'s "not found", its write refused, overrides nothing the other window has written since, so that window\'s "shown" (its data service showed the deposit), its reopen (a try of the same bytes) and its drop (a first broadcast refused outright) stand; a "not found" no other window touched is kept',
    refused6b && reopened6b === true && onDisk6b === 'sent shown, sent, undefined, lost' && read(xlog, H6B) === onDisk6b, `storage ${onDisk6b}; this window ${read(xlog, H6B)}`)

  // The other way round: the other window's `final` is read from what was
  // missing too (the same "not found" or "nothing paid" heard again two weeks
  // on), and its status check settled the row without what this window had
  // read of it since, its write refused.
  s = await both()
  const OUT6c = txidOf('h6c payout')
  const H6C = ['h6c reopened', 'h6c found', 'h6c shown', 'h6c paid', 'h6c final here']
  await put([
    stored('h6c reopened', { ts: T0 + 1, state: 'lost' }),
    stored('h6c found', { ts: T0 + 2, state: 'lost' }),
    stored('h6c shown', { ts: T0 + 3, state: 'lost' }),
    stored('h6c paid', { ts: T0 + 4, state: 'none' }),
    stored('h6c final here', { ts: T0 + 5, state: 'lost' }),
  ])
  await xlogB.syncXSwaps()
  let reopened6c
  const refused6c = await refusedHere(async () => {
    // a fresh review is about to send the first swap's bytes again (sendXSwap reopens its row just before the broadcast)
    reopened6c = await xlog.reopenXSwap('btc', txidOf('h6c reopened'), s.a)
    // the status check: both swap servers show the second under way and the coin's data service shows its deposit; that
    // service shows the third's deposit; both servers show the fourth paid out; the fifth is still not found, for good
    await xlog.updateXSwap('btc', txidOf('h6c found'), { state: 'swapping', shown: true }, s.a)
    await xlog.updateXSwap('btc', txidOf('h6c shown'), { shown: true }, s.a)
    await xlog.updateXSwap('btc', txidOf('h6c paid'), { state: 'paid', outId: OUT6c }, s.a)
    await xlog.updateXSwap('btc', txidOf('h6c final here'), { final: true }, s.a)
  })
  // the other window's status check, which read none of that, settles the first four for good, and the coin's
  // data service shows it the fifth's deposit
  for (const l of H6C.slice(0, 4)) await xlogB.updateXSwap('btc', txidOf(l), { final: true }, s.b)
  await xlogB.updateXSwap('btc', txidOf('h6c final here'), { shown: true }, s.b)
  await landedB()
  const settled6c = rowIn((await disk())?.list, 'h6c reopened') === 'lost final'
  // this window reads storage again, as sendXSwap's keepRecord does right after the broadcast
  await xlog.syncXSwaps()
  const reads6c = read(xlog, H6C)
  const followed6c = H6C.filter((l) => xlog.followedXSwaps().some((r) => r.txid === txidOf(l))).join(', ')
  // the browser has room again: this window records a swap
  xlog.recordXSwap(record('h6c next', { ts: T0 + 9 }), s.a)
  const disk6c = await disk()
  const onDisk6c = H6C.map((l) => rowIn(disk6c?.list, l)).join(', ')
  await xlogB.syncXSwaps()
  check('H6c ...and the other window\'s `final`, when that is all it changed since this window last read the row, gives way to what this window read since with its write refused: a send of the same bytes about to go out again (the row reopened), the swap found under way, the deposit shown, a payout both servers show for a swap finished with nothing paid; each such row is followed again (the paid one has ended), on storage and in both windows. This window\'s own `final` still gives way to the other\'s "shown"',
    refused6c && reopened6c === true && settled6c && reads6c === `sent, swapping shown, lost shown, paid ${OUT6c.slice(0, 6)}, lost shown` && reads6c === onDisk6c &&
      read(xlogB, H6C) === onDisk6c && followed6c === 'h6c reopened, h6c found, h6c shown, h6c final here',
    `this window read ${reads6c}, following ${followed6c || 'none'}; storage ${onDisk6c}; the other window ${read(xlogB, H6C)}`)

  s = await both()
  const H7 = ['h7 dropped here', 'h7 dropped alone', 'h7 dropped there', 'h7 next']
  H7.slice(0, 3).forEach((l, i) => xlog.recordXSwap(record(l, { ts: T0 + i }), s.a))
  await landed()
  await xlogB.syncXSwaps()
  const refused7 = await refusedHere(async () => {
    await xlog.dropXSwap('btc', txidOf('h7 dropped here'), s.a)
    await xlog.dropXSwap('btc', txidOf('h7 dropped alone'), s.a)
    await xlog.updateXSwap('btc', txidOf('h7 dropped there'), { state: 'seen' }, s.a)
  })
  await xlogB.updateXSwap('btc', txidOf('h7 dropped here'), { state: 'seen' }, s.b)
  await xlogB.dropXSwap('btc', txidOf('h7 dropped there'), s.b)
  await landedB()
  // the browser has room again: this window records a swap, reading storage first as sendXSwap does
  await xlog.syncXSwaps()
  xlog.recordXSwap(record('h7 next', { ts: T0 + 9 }), s.a)
  const disk7 = await disk()
  const onDisk7 = H7.map((l) => rowIn(disk7?.list, l)).join(', ')
  check('H7 a removal against another window\'s change, both ways: a swap this window dropped (its write refused) that the other window has since seen move on keeps its row, one the other window dropped while this window saw it move on is put back as this window has it, and a drop nobody else touched still goes, on storage and in this window',
    refused7 && onDisk7 === 'seen, undefined, seen, sent' && read(xlog, H7) === onDisk7, `storage ${onDisk7}; this window ${read(xlog, H7)}`)

  s = await both()
  const settled7 = Array.from({ length: xlog.XSWAP_KEEP }, (_, i) => stored(`h7b paid ${i}`, { ts: T0 - 50_000 + i, state: 'paid', outId: txidOf(`h7b out ${i}`) }))
  await put([stored('h7b found', { state: 'lost', ts: T0 - 900_000 }), ...settled7])
  await xlogB.syncXSwaps()
  // this window settles the lost row for good: the write that does it prunes it (the oldest of 101 rows no longer followed), and is refused
  const refused7b = await refusedHere(() => xlog.updateXSwap('btc', txidOf('h7b found'), { final: true }, s.a))
  const prunedHere = xlog.findXSwap('btc', txidOf('h7b found')) === undefined && xlog.xswaps().length === xlog.XSWAP_KEEP
  // the other window finds the swap after all
  await xlogB.updateXSwap('btc', txidOf('h7b found'), { state: 'seen', shown: true }, s.b)
  await landedB()
  await xlog.syncXSwaps()
  const followedAgain = xlog.followedXSwaps().some((r) => r.txid === txidOf('h7b found'))
  xlog.recordXSwap(record('h7b next', { ts: T0 }), s.a)
  const disk7b = await disk()
  check('H7b ...and against a prune: a swap this window settled for good and pruned past the limit, in one write the browser refused, which the other window then found under way, keeps its row on storage and is followed here again',
    refused7b && prunedHere && followedAgain && stateOf('h7b found') === 'seen' && rowIn(disk7b?.list, 'h7b found') === 'seen shown' && rowIn(disk7b?.list, 'h7b next') === 'sent',
    `pruned here: ${prunedHere}; followed again: ${followedAgain}; storage: ${rowIn(disk7b?.list, 'h7b found')}`)

  // Prunes there. The other window prunes a row once it no longer follows
  // it, and that is the one way a row `seen`, `swapping` or `paying` there
  // leaves the disk: the swap had ended there. Nothing this window read
  // before then may bring it back at an earlier stage.
  s = await both()
  const OUT7c = txidOf('h7c payout')
  const settled7c = Array.from({ length: xlog.XSWAP_KEEP - 1 }, (_, i) => stored(`h7c paid ${i}`, { ts: T0 + 1000 + i, state: 'paid', outId: txidOf(`h7c out ${i}`) }))
  await put([stored('h7c ended there', { ts: T0, state: 'swapping' }), ...settled7c])
  await xlogB.syncXSwaps()
  // this window's status check: the payout is planned; the browser refuses the write
  const refused7c = await refusedHere(() => xlog.updateXSwap('btc', txidOf('h7c ended there'), { state: 'paying' }, s.a))
  // the other window's, a moment later: paid out. It then records a swap, and the list, full, sheds its oldest row no longer followed: that one
  const paid7c = await xlogB.updateXSwap('btc', txidOf('h7c ended there'), { state: 'paid', outId: OUT7c }, s.b)
  await xlogB.syncXSwaps()
  xlogB.recordXSwap(record('h7c new there', { ts: T0 + 5000 }), s.b)
  await landedB()
  const prunedThere7c = rowIn((await disk())?.list, 'h7c ended there') === 'undefined'
  await xlog.syncXSwaps()
  const read7c = brief(xlog.findXSwap('btc', txidOf('h7c ended there')))
  const followed7c = xlog.followedXSwaps().map((r) => (r.txid === txidOf('h7c new there') ? 'new' : r.txid === txidOf('h7c ended there') ? 'ended' : '?')).join(', ')
  // the browser has room again: this window's next step lands
  const step7c = await xlog.updateXSwap('btc', txidOf('h7c new there'), { state: 'seen' }, s.a)
  const disk7c = await disk()
  await xlogB.syncXSwaps()
  check('H7c a row the swap network had shown (`swapping` there) that the other window ended and then pruned (the list full, it the oldest row no longer followed) stays off: this window\'s step of it, refused, made before the payout, doesn\'t bring it back at that earlier stage, followed again, on storage or in either window, and the other window\'s new swap is there with this window\'s step',
    refused7c && paid7c?.state === 'paid' && prunedThere7c && read7c === 'undefined' && followed7c === 'new' && step7c?.state === 'seen' && rowIn(disk7c?.list, 'h7c ended there') === 'undefined' &&
      rowIn(disk7c?.list, 'h7c new there') === 'seen' && disk7c?.list?.length === xlog.XSWAP_KEEP && xlogB.findXSwap('btc', txidOf('h7c ended there')) === undefined,
    `this window read ${read7c}, following ${followed7c || 'none'}; storage ${rowIn(disk7c?.list, 'h7c ended there')}, ${disk7c?.list?.length} rows; the other window ${brief(xlogB.findXSwap('btc', txidOf('h7c ended there')))}`)

  // A `lost` or `none` row can also leave the disk settled for good there, a
  // "not found" or "nothing paid" heard again two weeks on: then what this
  // window found since is worth more, and the row comes back.
  s = await both()
  const OUT7d = txidOf('h7d payout')
  const H7D = ['h7d found', 'h7d reopened', 'h7d shown', 'h7d final here']
  const settled7d = Array.from({ length: xlog.XSWAP_KEEP - H7D.length }, (_, i) => stored(`h7d paid ${i}`, { ts: T0 + 1000 + i, state: 'paid', outId: txidOf(`h7d out ${i}`) }))
  await put([...H7D.map((l, i) => stored(l, { ts: T0 + i, state: l === 'h7d final here' ? 'none' : 'lost' })), ...settled7d])
  await xlogB.syncXSwaps()
  let reopened7d
  const refused7d = await refusedHere(async () => {
    // this window's status check finds the first under way, a fresh review is about to send the second's bytes
    // again, the coin's data service shows the third's deposit, and the fourth's "nothing paid" is settled for good
    await xlog.updateXSwap('btc', txidOf('h7d found'), { state: 'swapping', shown: true }, s.a)
    reopened7d = await xlog.reopenXSwap('btc', txidOf('h7d reopened'), s.a)
    await xlog.updateXSwap('btc', txidOf('h7d shown'), { shown: true }, s.a)
    await xlog.updateXSwap('btc', txidOf('h7d final here'), { final: true }, s.a)
  })
  // the other window, which read none of that, settles the first three for good and sees the fourth paid out after
  // all; it then records four swaps, and the list, full, sheds its four oldest rows no longer followed: those four
  for (const l of H7D.slice(0, 3)) await xlogB.updateXSwap('btc', txidOf(l), { final: true }, s.b)
  await xlogB.updateXSwap('btc', txidOf('h7d final here'), { state: 'paid', outId: OUT7d }, s.b)
  await xlogB.syncXSwaps()
  H7D.forEach((_, i) => xlogB.recordXSwap(record(`h7d new ${i}`, { ts: T0 + 5000 + i }), s.b))
  await landedB()
  const disk7dBefore = await disk()
  const prunedThere7d = H7D.every((l) => rowIn(disk7dBefore?.list, l) === 'undefined')
  await xlog.syncXSwaps()
  const reads7d = read(xlog, H7D)
  const followed7d = H7D.filter((l) => xlog.followedXSwaps().some((r) => r.txid === txidOf(l))).join(', ')
  // the browser has room again: this window records a swap, reading storage first as sendXSwap does
  await xlog.syncXSwaps()
  xlog.recordXSwap(record('h7d next', { ts: T0 + 9000 }), s.a)
  const disk7d = await disk()
  const onDisk7d = H7D.map((l) => rowIn(disk7d?.list, l)).join(', ')
  await xlogB.syncXSwaps()
  check('H7d ...but a `lost` row the other window settled for good and pruned comes back as this window read it since, its write refused, and is followed again, on storage and in both windows: the swap found under way, a send of the same bytes about to go out again, the deposit shown. This window\'s own `final` brings back no row (that window saw the swap paid out, then pruned it)',
    refused7d && reopened7d === true && prunedThere7d && reads7d === 'swapping shown, sent, lost shown, undefined' && onDisk7d === reads7d && read(xlogB, H7D) === onDisk7d &&
      followed7d === 'h7d found, h7d reopened, h7d shown' && rowIn(disk7d?.list, 'h7d next') === 'sent' && disk7d?.list?.length === xlog.XSWAP_KEEP,
    `pruned there: ${prunedThere7d}; this window read ${reads7d}, following ${followed7d || 'none'}; storage ${onDisk7d}, ${disk7d?.list?.length} rows; the other window ${read(xlogB, H7D)}`)

  // ...and so does one this window had already heard settled for good
  // there: its reading stood over that `final` (H6c), so the copy it last
  // saw there was the settled row, and once the other window pruned that,
  // the merge refused to put the row back (its base row was `final`): the
  // swap left the list and was followed nowhere (final verification of the
  // swap list's merge, 2026-12-17)
  s = await both()
  const H7E = ['h7e found', 'h7e reopened', 'h7e shown']
  const settled7e = Array.from({ length: xlog.XSWAP_KEEP - H7E.length }, (_, i) => stored(`h7e paid ${i}`, { ts: T0 + 1000 + i, state: 'paid', outId: txidOf(`h7e out ${i}`) }))
  await put([...H7E.map((l, i) => stored(l, { ts: T0 + i, state: 'lost' })), ...settled7e])
  await xlogB.syncXSwaps()
  let reopened7e
  const refused7e = await refusedHere(async () => {
    // this window finds the first under way, a fresh review is about to send the second's bytes again, and the coin's
    // data service shows the third's deposit
    await xlog.updateXSwap('btc', txidOf('h7e found'), { state: 'swapping', shown: true }, s.a)
    reopened7e = await xlog.reopenXSwap('btc', txidOf('h7e reopened'), s.a)
    await xlog.updateXSwap('btc', txidOf('h7e shown'), { shown: true }, s.a)
  })
  // the other window, which read none of that, settles the three for good
  for (const l of H7E) await xlogB.updateXSwap('btc', txidOf(l), { final: true }, s.b)
  await landedB()
  // this window hears of it (its storage event) and reads storage again: its readings stand over that `final`
  await xlog.syncXSwaps()
  const between7e = read(xlog, H7E)
  // the other window then records three swaps, and the list, full, sheds its three oldest rows no longer followed: those three
  await xlogB.syncXSwaps()
  H7E.forEach((_, i) => xlogB.recordXSwap(record(`h7e new ${i}`, { ts: T0 + 5000 + i }), s.b))
  await landedB()
  const disk7eBefore = await disk()
  const prunedThere7e = H7E.every((l) => rowIn(disk7eBefore?.list, l) === 'undefined')
  await xlog.syncXSwaps()
  const reads7e = read(xlog, H7E)
  const followed7e = H7E.filter((l) => xlog.followedXSwaps().some((r) => r.txid === txidOf(l))).join(', ')
  // the browser has room again: this window records a swap, reading storage first as sendXSwap does
  await xlog.syncXSwaps()
  xlog.recordXSwap(record('h7e next', { ts: T0 + 9000 }), s.a)
  const disk7e = await disk()
  const onDisk7e = H7E.map((l) => rowIn(disk7e?.list, l)).join(', ')
  await xlogB.syncXSwaps()
  check('H7e ...also when this window had already read that `final` there and kept its own reading over it (H6c) before the other window pruned the row: the swap found under way, a send of the same bytes about to go out again and the deposit shown come back and are followed again, on storage and in both windows (they left the list, followed nowhere)',
    refused7e && reopened7e === true && between7e === 'swapping shown, sent, lost shown' && prunedThere7e && reads7e === between7e && onDisk7e === reads7e &&
      read(xlogB, H7E) === onDisk7e && followed7e === 'h7e found, h7e reopened, h7e shown' && rowIn(disk7e?.list, 'h7e next') === 'sent' && disk7e?.list?.length === xlog.XSWAP_KEEP,
    `between: ${between7e}; pruned there: ${prunedThere7e}; this window read ${reads7e}, following ${followed7e || 'none'}; storage ${onDisk7e}, ${disk7e?.list?.length} rows; the other window ${read(xlogB, H7E)}`)

  // ...and a `lost` of this window's own comes back where the row was
  // `lost` there too, settled for good or not: no window drops such a row
  // (only a `sent` one), so it left by a prune once settled, and the row is
  // followed again until a check settles it once more (H7e's reading, then
  // this window's own "not found"; verification of 3a66a4f, 2026-12-17)
  s = await both()
  const settled7e2 = Array.from({ length: xlog.XSWAP_KEEP - 1 }, (_, i) => stored(`h7e2 paid ${i}`, { ts: T0 + 1000 + i, state: 'paid', outId: txidOf(`h7e2 out ${i}`) }))
  await put([stored('h7e2 lost again', { ts: T0, state: 'lost' }), ...settled7e2])
  await xlogB.syncXSwaps()
  // a fresh review is about to send the bytes again (the row reopened), the browser refusing the write
  const reopened7e2 = await refusedHere(() => xlog.reopenXSwap('btc', txidOf('h7e2 lost again'), s.a))
  await xlogB.updateXSwap('btc', txidOf('h7e2 lost again'), { final: true }, s.b) // the other window settles it for good
  await landedB()
  await xlog.syncXSwaps() // this window's `sent` stands over that lone `final`
  const between7e2 = brief(xlog.findXSwap('btc', txidOf('h7e2 lost again')))
  // this window's status check, its writes refused: never seen, twice, so its own "not found"
  const own7e2 = await refusedHere(async () => {
    await xlog.updateXSwap('btc', txidOf('h7e2 lost again'), { unseenAt: T0 + 99 }, s.a)
    await xlog.updateXSwap('btc', txidOf('h7e2 lost again'), { state: 'lost' }, s.a)
  })
  // the other window records a swap, and the list, full, sheds the settled row
  await xlogB.syncXSwaps()
  xlogB.recordXSwap(record('h7e2 new there', { ts: T0 + 5000 }), s.b)
  await landedB()
  const prunedThere7e2 = rowIn((await disk())?.list, 'h7e2 lost again') === 'undefined'
  await xlog.syncXSwaps()
  const read7e2 = brief(xlog.findXSwap('btc', txidOf('h7e2 lost again')))
  const followed7e2 = xlog.followedXSwaps().some((r) => r.txid === txidOf('h7e2 lost again'))
  check("H7e2 ...and a `lost` of this window's own comes back where the row was `lost` there too, settled for good or not (no window drops such a row): followed again, until a check settles it once more",
    reopened7e2 && between7e2 === 'sent' && own7e2 && prunedThere7e2 && read7e2 === 'lost' && followed7e2,
    `between ${between7e2}; pruned there: ${prunedThere7e2}; this window read ${read7e2}, followed ${followed7e2}`)

  // A row this window read as paid out and then pruned, in writes the
  // browser refused, which the other window, reading none of that, settled
  // for good as not found: kept, that `final` ended the swap as not found,
  // for good, on storage and in both windows, though both swap servers had
  // shown its payout here. This window's removal goes, as it does where the
  // other window left the row as this window last saw it (final
  // verification of the swap list's merge, 2026-12-17).
  s = await both()
  const OUT7f = txidOf('h7f payout')
  const settled7f = Array.from({ length: xlog.XSWAP_KEEP - 2 }, (_, i) => stored(`h7f paid ${i}`, { ts: T0 + 1000 + i, state: 'paid', outId: txidOf(`h7f out ${i}`) }))
  await put([stored('h7f paid here', { ts: T0, state: 'lost' }), stored('h7f under way', { ts: T0 + 4000 }), ...settled7f])
  await xlogB.syncXSwaps()
  const refused7f = await refusedHere(async () => {
    // this window's status check: both swap servers show the payout, and the coin's data service the deposit
    await xlog.updateXSwap('btc', txidOf('h7f paid here'), { state: 'paid', outId: OUT7f, shown: true }, s.a)
    // the user starts a swap here: sendXSwap reads storage and records its row, a write that sheds the list's oldest row
    // no longer followed (the one just paid out), finds the record not stored, and drops the new row
    await xlog.syncXSwaps()
    xlog.recordXSwap(record('h7f new here', { ts: T0 + 5000 }), s.a)
    if (!(await xlog.xswapsStored())) await xlog.dropXSwap('btc', txidOf('h7f new here'), s.a)
  })
  const prunedHere7f = xlog.findXSwap('btc', txidOf('h7f paid here')) === undefined
  // the other window's status check, which read none of that: "not found" heard again two weeks on, settled for good
  await xlogB.updateXSwap('btc', txidOf('h7f paid here'), { final: true }, s.b)
  await landedB()
  await xlog.syncXSwaps()
  const read7f = brief(xlog.findXSwap('btc', txidOf('h7f paid here')))
  // the browser has room again: this window's next status step lands
  const step7f = await xlog.updateXSwap('btc', txidOf('h7f under way'), { state: 'seen' }, s.a)
  const disk7f = await disk()
  await xlogB.syncXSwaps()
  check('H7f a row this window read as paid out and pruned, its writes refused, leaves the list though the other window, which read none of that, settled it for good as not found meanwhile: the removal goes as where the other window left the row as this window saw it, and the swap isn\'t left "not found" for good, on storage or in either window',
    refused7f && prunedHere7f && read7f === 'undefined' && step7f?.state === 'seen' && rowIn(disk7f?.list, 'h7f paid here') === 'undefined' &&
      rowIn(disk7f?.list, 'h7f under way') === 'seen' && xlogB.findXSwap('btc', txidOf('h7f paid here')) === undefined,
    `pruned here: ${prunedHere7f}; this window read ${read7f}; storage ${rowIn(disk7f?.list, 'h7f paid here')}; the other window ${brief(xlogB.findXSwap('btc', txidOf('h7f paid here')))}`)

  // ...while a row the other window moved on before settling it is that
  // window's reading, which stands over this window's removal, as any
  // change the other window made since does
  s = await both()
  const settled7f2 = Array.from({ length: xlog.XSWAP_KEEP }, (_, i) => stored(`h7f2 paid ${i}`, { ts: T0 - 50_000 + i, state: 'paid', outId: txidOf(`h7f2 out ${i}`) }))
  await put([stored('h7f2 ended there', { state: 'lost', ts: T0 - 900_000 }), ...settled7f2])
  await xlogB.syncXSwaps()
  // this window settles the lost row for good: the write that does it prunes it (the oldest of 101 rows no longer followed), and is refused
  const refused7f2 = await refusedHere(() => xlog.updateXSwap('btc', txidOf('h7f2 ended there'), { final: true }, s.a))
  const prunedHere7f2 = xlog.findXSwap('btc', txidOf('h7f2 ended there')) === undefined
  // the other window reads it as finished with nothing paid, both swap servers agreeing, and later settles that for good
  await xlogB.updateXSwap('btc', txidOf('h7f2 ended there'), { state: 'none' }, s.b)
  await xlogB.updateXSwap('btc', txidOf('h7f2 ended there'), { final: true }, s.b)
  await landedB()
  await xlog.syncXSwaps()
  const read7f2 = brief(xlog.findXSwap('btc', txidOf('h7f2 ended there')))
  check("H7f2 ...while a row the other window moved on and then settled for good is that window's reading, which stands over this window's removal: finished with nothing paid, for good",
    refused7f2 && prunedHere7f2 && read7f2 === 'none final', `pruned here: ${prunedHere7f2}; this window read ${read7f2}`)

  s = await both()
  const carriedOld = { ...stored('h8 carried'), state: 'dormant', n: 1 }
  await put([stored('h8 ours', { ts: T0 + 1 }), carriedOld])
  const refused8 = await refusedHere(async () => {
    await xlog.updateXSwap('btc', txidOf('h8 ours'), { state: 'seen' }, s.a)
    xlog.recordXSwap(record('h8 both', { ts: T0 + 2 }), s.a)
  })
  // a newer build in another window changes the row it carried here, adds one, and writes its own row for the swap this window has just recorded: none of them a row this build can read
  const carriedNew = { ...stored('h8 carried'), state: 'dormant', n: 2 }
  const theirsNew = { ...stored('h8 theirs'), state: 'dormant' }
  const theirsBoth = { ...stored('h8 both', { ts: T0 + 3 }), state: 'asleep' }
  await otherBuildWrites({ v: 1, list: [stored('h8 ours', { ts: T0 + 1 }), carriedNew, theirsNew, theirsBoth] })
  // the browser has room again: this window's next step
  await xlog.updateXSwap('btc', txidOf('h8 ours'), { state: 'swapping' }, s.a)
  const disk8 = await disk()
  check('H8 rows this build can\'t read stand as storage holds them: after this window\'s refused write, another build\'s change to a row this window carried, its new row, and its row for a swap this window had just recorded all reach storage exactly as that build wrote them, beside this window\'s own step; the last stands in place of this window\'s row, which this build then reports unreadable, and won\'t send',
    refused8 && disk8?.list?.length === 4 && rowIn(disk8.list, 'h8 ours') === 'swapping' && same(disk8.list.slice(1), [carriedNew, theirsNew, theirsBoth]) &&
      xlog.xswapUnreadable('btc', txidOf('h8 both')) === true && xlog.findXSwap('btc', txidOf('h8 both')) === undefined,
    `storage: ${big((Array.isArray(disk8?.list) ? disk8.list : []).map((r) => `${r?.state}${r?.n === undefined ? '' : r.n}`))}`)

  s = await both()
  await put([stored('h9 one'), stored('h9 two', { ts: T0 + 1 })])
  const refused9 = await refusedHere(() => xlog.updateXSwap('btc', txidOf('h9 one'), { state: 'seen' }, s.a))
  // a newer version of the wallet writes the list in another window
  const newer9 = [stored('h9 one', { state: 'swapping' }), stored('h9 two', { ts: T0 + 1 }), { ...stored('h9 its own'), state: 'dormant' }]
  await otherBuildWrites({ v: 2, list: newer9 })
  const blob9 = store.get(KEY)
  // the browser has room again: this window tries to write
  const step9 = await xlog.updateXSwap('btc', txidOf('h9 two'), { state: 'seen' }, s.a)
  const record9 = thrown(() => xlog.recordXSwap(record('h9 new'), s.a))
  await landed()
  const disk9 = await disk()
  check('H9 a list a newer version wrote while this window\'s write was refused stands exactly as stored: this window then holds it as that version wrote it (shown as far as it reads, and not writable), its next update and record are refused, and storage keeps the same bytes, still v 2',
    refused9 && same(sec.secureGet('xswaps'), { v: 2, list: newer9 }) && xlog.xswapsWritable() === false && stateOf('h9 one') === 'swapping' && step9 === null &&
      record9?.message === xlog.XSWAPS_NEWER && store.get(KEY) === blob9 && disk9?.v === 2 && same(disk9.list, newer9), `writable ${xlog.xswapsWritable()}; ${big(step9)}; ${record9?.message}; storage v ${disk9?.v}`)

  s = await both()
  await put([stored('h10 kept'), stored('h10 moved', { ts: T0 + 1 })])
  const refused10 = await refusedHere(() => xlog.updateXSwap('btc', txidOf('h10 moved'), { state: 'seen' }, s.a))
  // storage now holds something that is no list
  await otherBuildWrites({ v: 1, list: 'no list' })
  await xlog.syncXSwaps()
  const view10 = xlog.xswaps().map(brief).join(', ')
  const writable10 = xlog.xswapsWritable()
  const step10 = await xlog.updateXSwap('btc', txidOf('h10 moved'), { state: 'swapping' }, s.a)
  const disk10 = await disk()
  // the merge alone, on values of every shape
  const ok10 = stored('h10 kept')
  const SHAPES = [undefined, null, 0, 'x', [], {}, { v: 1 }, { v: 1, list: null }, { v: '1', list: [ok10] }, { v: 2 }, { v: 3, list: [ok10] }, { v: 1, list: [null, 7, 'a', [], {}] },
    { v: 1, list: [ok10] }, { v: 1, list: [{ ...ok10, state: 'seen' }] }, { v: 1, list: [{ ...ok10, state: 'dormant' }, { ...ok10, txid: ok10.txid.toUpperCase() }] }]
  const newerShape = (x) => x !== null && typeof x === 'object' && typeof x.v === 'number' && x.v > 1
  const ownShape = (x) => x !== null && typeof x === 'object' && x.v === 1 && Array.isArray(x.list)
  const wrong10 = []
  for (const [i, base] of SHAPES.entries()) {
    for (const [j, mine] of SHAPES.entries()) {
      for (const [k, fresh] of SHAPES.entries()) {
        const before = JSON.stringify([base, mine, fresh])
        try {
          const out = xlog.mergeXSwaps(base, mine, fresh)
          if ((newerShape(fresh) || !ownShape(mine)) && out !== fresh) wrong10.push(`${i},${j},${k}: not storage's copy`)
        } catch (e) {
          wrong10.push(`${i},${j},${k}: ${e instanceof Error ? e.message : String(e)}`)
        }
        if (JSON.stringify([base, mine, fresh]) !== before) wrong10.push(`${i},${j},${k}: an input changed`)
      }
    }
  }
  check(`H10 storage holding something that is no list, after this window's refused write, reads as no record, as it always has (G4), with this window's own step on top, and its next write replaces it; and the merge the store runs is pure and never throws: of ${SHAPES.length ** 3} triples of values of every shape none throws or changes an input, and for a newer list, or a copy of this window's that is no list of this build's, storage's copy comes back as it is`,
    refused10 && view10 === 'seen' && writable10 === true && step10?.state === 'swapping' && disk10?.v === 1 && disk10.list?.length === 1 && rowIn(disk10.list, 'h10 moved') === 'swapping' && wrong10.length === 0,
    `this window read ${view10}; storage ${String(big(disk10)).slice(0, 60)}; ${wrong10.length} wrong: ${wrong10.slice(0, 3).join(' | ')}`)
  secB.lockSecureStore()
})

console.log('--- J. the module\'s own rules ---')
await group('J', async () => {
  const src = readFileSync('src/lib/xswaplog.ts', 'utf8')
  const header = src.slice(0, src.indexOf('\nimport '))
  const own = imports(src).filter((i) => !i.type).map((i) => i.from).sort()
  const CALLS = /\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource/
  const HEAVY = /(?:^|\/)(?:evm|sol|tron|solswap|solstake|tronstake|txbuild|xswap|api|esplora|blockcypher|bitcore|prices)\.ts$|(?:^|\/)engines\//
  const heavy = [...loads].filter((f) => HEAVY.test(f))
  const calling = [...loads].filter((f) => CALLS.test(readFileSync(f, 'utf8')))
  check('J1 the record module imports the address check, the secure store and the coin table, and all it loads with them reaches no engine, no transaction builder, no provider, not the module that calls the swap network, and nothing that holds a network call',
    own.join() === './addrcheck,./securestore,./xswapcfg' && ['src/lib/xswaplog.ts', 'src/lib/addrcheck.ts', 'src/lib/securestore.ts', 'src/lib/xswapcfg.ts'].every((f) => loads.has(f)) && heavy.length === 0 && calling.length === 0, `${own.join()} | ${[...loads].join(', ')} | ${[...heavy, ...calling].join(', ')}`)
  check('J2 its header says in one sentence that there is no lock across windows in this version, and what becomes of a change lost that way', /There is no lock across windows \(Web Locks\) in this version, so\s[^.]+\./.test(header.replace(/\n\/\/ ?/g, ' ')) && /put back by sendXSwap/.test(header.replace(/\n\/\/ ?/g, ' ')))
  check('J3 the list keeps its version: the module writes `v: 1` and names no other', (src.match(/\bv: \d+/g) ?? []).every((m) => m === 'v: 1') && /secureSet\(NAME, \{ v: 1, list:/.test(src))
  check('J4 the names other modules are written against are there: followedXSwaps, updateXSwap with its options, reopenXSwap, dropXSwap, xswapsWritable, xswapUnreadable and the two messages; unfinishedXSwaps, findXSwap and the rest as before',
    ['xswaps', 'xswapsFor', 'findXSwap', 'unfinishedXSwaps', 'followedXSwaps', 'xswapFinished', 'recordXSwap', 'updateXSwap', 'reopenXSwap', 'dropXSwap', 'xswapsWritable', 'xswapUnreadable', 'syncXSwaps', 'xswapsStored', 'onXSwapsChange', 'xswapsRevision']
      .every((n) => typeof xlog[n] === 'function') && xlog.updateXSwap.length === 5 && xlog.reopenXSwap.length === 3 && typeof xlog.XSWAPS_NEWER === 'string' && typeof xlog.XSWAP_UNREADABLE === 'string' && xlog.XSWAP_KEEP === 100)
  const hidden = /[\p{Cf}\p{Co}\p{Zl}\p{Zp}\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/u.test(readFileSync('scripts/check-xswaplog.mjs', 'utf8'))
  check('J5 this check holds no invisible or direction-changing character, and no text of a network call', !hidden && !CALLS.test(readFileSync('scripts/check-xswaplog.mjs', 'utf8').replace(/const CALLS = .*/, '')))
})

crypto.subtle.encrypt = realEncrypt
console.log(failures === 0 ? '\nAll swap-record checks passed.' : `\n${failures} CHECK(S) FAILED.`)
process.exit(failures === 0 ? 0 : 1)
