// check-amounts.mjs — OFFLINE (mock RPCs, no network).
//
// Fees, balances and amounts that the 2026-10-27 bug audit found wrong.
// This suite proves:
//   A. EVM: every native send is estimated — Arbitrum's plain transfer needs
//      ~21.5k gas, and the old hardcoded 21 000 failed every ETH send there;
//      an ordinary account on an L1 chain keeps exactly 21 000; Base's L1
//      data fee is reserved (MAX leaves room for it, the fee shown includes
//      it, a token send's ETH check counts it); native sends to 0x0 refused;
//      fees from the RPC are held to 1,000 gwei a gas (100 priority) (A11);
//      an explorer that never answers can't hold a lookup open (A12);
//   B. TRON: USDT balance read from the token contract (a never-activated
//      holder's USDT used to read 0); USDT fees at the chain's own energy
//      price (100 sun, not 420) minus the account's spare energy, plus
//      bandwidth when short; the fee cap sized from the estimate (and a
//      refusal when costs are abnormal); a test run the contract refuses is
//      refused; TRX fees for new and existing recipients;
//      Also (B9-B11): the zero address and the USDT contract are refused,
//      other contracts flagged; zero-value TRC-20 rows aren't history; a
//      rate-limited history half keeps its rows and marks the list partial,
//      which the dashboard counts as a failed lookup; a 429 reads plainly;
//      and (B12) what TronGrid allows in a second is kept to, a refused lookup
//      is asked once more after the pause, a broadcast goes first and only
//      once; voting rewards that couldn't be read are never 0 TRX (B16g); and
//      what the node builds is signed only as asked for, every kind (B17);
//   C. typed amounts: a decimal comma works on every form ("0,5"), a number
//      that reads as a thousands grouping on this device ("1,234" in the US)
//      or carries two marks is refused, and every amount the wallet fills
//      in (a scanned request, Max) reads back exactly in every locale;
//   D. what the wallet says of an EVM error, a small fee and money that
//      arrived: the library's errors in plain words, a card's balance that no
//      server gave in the wallet's own (D1f), and "Received" for payments,
//      not for what its own swap has just brought in (D5b to D5e);
//   E. UTXO fee rates from any service are clamped to 1-1,000 sat/vB.
//   F. Solana staking: when SOL someone sent to the wallet's stake addresses
//      leaves no slot free, the refusal says so (never "Withdraw a finished
//      stake" while nothing is staked), and a slot answer that isn't one
//      entry per slot is a failed read (audit 2026-12-16, engines-2), for the
//      list of stakes too (F5b); one that couldn't be read is never "Nothing
//      staked" (F6c); and the USDC is read as of the same moment as the SOL
//      beside it (F8, review 2026-12-23).
//   G. every symbol a card draws a 7-day sparkline for (as Dashboard hands
//      them out, and App asks for them) has a price-history source: SOL and
//      BNB had none (audit 2026-12-16, engines-7).
const store = new Map()
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => void store.set(k, String(v)),
  removeItem: (k) => void store.delete(k),
}
const { bytesToHex, hexToBytes } = await import('@noble/hashes/utils')
const { sha256 } = await import('@noble/hashes/sha2')
const { onVirtualClock } = await import('./virtual-clock.mjs')
const { unlockSecureStore } = await import('../src/lib/securestore.ts')
const evm = await import('../src/lib/evm.ts')
const tron = await import('../src/lib/tron.ts')

const MN = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'
await unlockSecureStore(MN)
let failures = 0
const check = (name, cond, detail = '') => {
  if (!cond) failures++
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
}
const rejects = async (fn) => {
  try {
    await fn()
    return null
  } catch (e) {
    return e
  }
}
const json = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } })

// ===========================================================================
// A. EVM — a JSON-RPC mock; `net` decides the answers
const ORACLE = '0x420000000000000000000000000000000000000f'
const net = { balance: 10n ** 16n, token: 0n, estimate: 21000n, estimateErr: false, l1: 750_648_592n, l1Err: false, code: '0x' }
const BLOCK = { number: '0x10', hash: '0x' + '22'.repeat(32), parentHash: '0x' + '33'.repeat(32), baseFeePerGas: '0x3b9aca00',
  timestamp: '0x1', gasLimit: '0x1c9c380', gasUsed: '0x0', difficulty: '0x0', transactions: [], logsBloom: '0x' + '00'.repeat(256),
  miner: '0x0000000000000000000000000000000000000000', extraData: '0x', nonce: '0x0000000000000000', sha3Uncles: '0x' + '44'.repeat(32),
  size: '0x1', stateRoot: '0x' + '55'.repeat(32), receiptsRoot: '0x' + '66'.repeat(32), transactionsRoot: '0x' + '77'.repeat(32), uncles: [] }
const hex32 = (v) => '0x' + v.toString(16).padStart(64, '0')
const evmFetch = async (_url, init) => {
  const { id, method, params } = JSON.parse(init.body)
  const ok = (result) => json({ jsonrpc: '2.0', id, result })
  const err = (message) => json({ jsonrpc: '2.0', id, error: { code: -32000, message } })
  switch (method) {
    case 'eth_getBalance': return ok('0x' + net.balance.toString(16))
    case 'eth_call':
      if (String(params[0]?.to).toLowerCase() === ORACLE) return net.l1Err ? err('execution reverted') : ok(hex32(net.l1))
      return ok(hex32(net.token))
    case 'eth_getBlockByNumber': return ok(net.baseFee === undefined ? BLOCK : { ...BLOCK, baseFeePerGas: '0x' + net.baseFee.toString(16) })
    case 'eth_maxPriorityFeePerGas': return ok('0x' + (net.priority ?? 10_000_000n).toString(16))
    case 'eth_getTransactionCount': return ok('0x3')
    case 'eth_getCode': return net.codeErr ? err('mock: getCode down') : ok(net.code)
    case 'eth_estimateGas': return net.estimateErr === 'revert' ? err('execution reverted') : net.estimateErr ? err(net.estimateErr === true ? 'header not found' : net.estimateErr) : ok('0x' + net.estimate.toString(16))
    case 'eth_chainId': return ok('0x1')
    default: return err(`mock: no ${method}`)
  }
}
globalThis.fetch = evmFetch

console.log('--- A. EVM fees ---')
{
  const key = evm.deriveEvmKey(MN)
  const TO = '0x1111111111111111111111111111111111111111'
  const send = (chain, extra = {}) => evm.prepareEvmSend({ chain, key, to: TO, amount: 10n ** 15n, asset: 'gas', ...extra })
  const { arbitrum, ethereum, base } = evm.EVM_CHAINS

  net.estimate = 21491n
  const a = await send(arbitrum).catch((e) => e)
  check('A1 Arbitrum: a plain ETH transfer is estimated (21 491) and gets headroom, not the hardcoded 21 000 that failed every send', a.request?.gas === (21491n * 12n) / 10n, String(a.request?.gas ?? a.message))
  net.estimate = 21000n
  const e = await send(ethereum).catch((e) => e)
  check('A2 Ethereum: an ordinary recipient keeps exactly 21 000', e.request?.gas === 21000n && e.feeWei === 21000n * e.request.maxFeePerGas)
  net.estimateErr = true
  const ea = await rejects(() => send(arbitrum))
  check("A3 Arbitrum, estimate unavailable: refused in plain words (21 000 can't work there)", /Couldn't work out the network fee/.test(ea?.message ?? ''), ea?.message?.slice(0, 60))
  const ee = await send(ethereum).catch((e) => e)
  check('A3b ...while an L1 chain falls back to 21 000 for an ordinary recipient', ee.request?.gas === 21000n)
  net.estimateErr = 'revert'
  const er = await rejects(() => send(ethereum))
  const ra = await rejects(() => send(arbitrum))
  check('A3c a test run the recipient reverts says the contract refused ETH, on any chain (it read "try again in a moment"; review 2026-10-28)',
    /refused ETH in a test run/.test(er?.message ?? '') && /refused ETH in a test run/.test(ra?.message ?? ''), er?.message?.slice(0, 60))
  const inWords = {}
  for (const said of ['out of gas: gas required exceeds: 16777216', 'gas required exceeds allowance (16777216)', 'invalid opcode: INVALID', 'EVM error: InvalidFEOpcode', 'invalid jump destination', 'stack underflow (0 <=> 1)', 'return data out of bounds', 'no backend is currently healthy to serve traffic', 'Internal error', 'EVM error: OutOfFunds']) {
    net.estimateErr = said
    inWords[said] = (await rejects(() => send(arbitrum)))?.message ?? 'ready'
  }
  check('A3d ...so does one the contract ends by burning all its gas or in a bad instruction, which no server calls a revert (review 2026-12-24), while a server\'s own trouble, or one that has yet to see the coins arrive, is still "try again"',
    Object.entries(inWords).every(([said, t]) => (/backend|Internal|OutOfFunds/.test(said) ? /Couldn't work out the network fee/ : /refused ETH in a test run/).test(t)), JSON.stringify(inWords).slice(0, 500))
  net.estimateErr = false

  net.estimate = 21000n
  const m = await send(base, { sendMax: true }).catch((e) => e)
  const l1Reserve = (net.l1 * 3n + 1n) / 2n
  check("A4 Base MAX leaves the L1 data fee (oracle's upper bound, half again as headroom) — it used to leave 0 and be refused",
    m.request !== undefined && m.amount === net.balance - 21000n * m.request.maxFeePerGas - l1Reserve && m.feeWei === 21000n * m.request.maxFeePerGas + l1Reserve,
    `amount ${m.amount}, fee ${m.feeWei}`)
  const plain = await send(base).catch((e) => e)
  check('A4b ...and an ordinary Base send shows the L1 fee in its network fee', plain.request !== undefined && plain.feeWei === 21000n * plain.request.maxFeePerGas + l1Reserve)
  const eth = await send(ethereum, { sendMax: true }).catch((e) => e)
  check('A4c a non-OP chain adds no L1 fee', eth.request !== undefined && eth.feeWei === 21000n * eth.request.maxFeePerGas && eth.amount === net.balance - eth.feeWei)
  net.l1Err = true
  const mo = await rejects(() => send(base, { sendMax: true }))
  check("A5 Base oracle unreadable: MAX refuses (it can't leave the right amount)", /data fee/.test(mo?.message ?? ''), mo?.message?.slice(0, 60))
  const po = await send(base).catch((e) => e)
  check('A5b ...an ordinary send still prepares', po.request !== undefined && po.feeWei === 21000n * po.request.maxFeePerGas)
  net.l1Err = false
  const z = await rejects(() => evm.prepareEvmSend({ chain: base, key, to: '0x0000000000000000000000000000000000000000', amount: 1n, asset: 'gas' }))
  check('A6 native ETH to the zero address is refused (tokens already were)', /zero address/.test(z?.message ?? ''))
  net.balance = 0n; net.token = 5_000_000n; net.estimate = 60000n
  const t = await rejects(() => evm.prepareEvmSend({ chain: base, key, to: TO, amount: 1_000_000n, asset: 'token' }))
  check("A7 Base token send with no ETH: the fee it says is needed includes the L1 data fee", /Not enough ETH/.test(t?.message ?? ''), t?.message?.slice(0, 60))
  net.balance = 10n ** 16n; net.token = 0n

  // BL20: the recipient's code
  net.codeErr = true
  const ce = await rejects(() => send(ethereum))
  check("A9 a failed code lookup refuses the send instead of reading as \"no code\" (bug audit 2026-10-27, BL20)", /Couldn't check the recipient/.test(ce?.message ?? ''), ce?.message?.slice(0, 60))
  net.codeErr = false
  net.token = 5_000_000n; net.estimate = 60000n
  const tokenSend = (chain) => evm.prepareEvmSend({ chain, key, to: TO, amount: 1_000_000n, asset: 'token' }).catch((e) => e)
  net.code = '0xef0100' + 'ab'.repeat(20)
  const d7702 = await tokenSend(ethereum)
  check('A9b an EIP-7702 account (a delegation, with a key behind it) is a wallet, not a contract', d7702?.recipientIsContract === false, d7702?.message)
  net.code = '0x6080604052'
  const dc = await tokenSend(ethereum)
  check('A9c ...while real contract code still is', dc?.recipientIsContract === true, dc?.message)
  net.code = '0x'
  // BL21: Arbitrum counts L1 data as gas
  net.estimate = 500_000n
  const arb = await tokenSend(arbitrum)
  check('A10 an Arbitrum token send whose gas includes expensive L1 data (500k) prepares (bug audit BL21)', arb?.request?.gas === 600_000n, arb?.message ?? String(arb?.request?.gas))
  const l1 = await tokenSend(ethereum)
  check('A10b ...while 500k on an L1 chain is still refused as unusual', /unusually large amount of gas/.test(l1?.message ?? ''), l1?.message?.slice(0, 60))
  net.estimate = 21000n; net.token = 0n
  // Both fee numbers come from the RPC: a hostile one could otherwise hand
  // most of a MAX send to the block producer (review 2026-10-29: untested).
  const GWEI = 10n ** 9n
  net.balance = 10n ** 18n; net.baseFee = 50_000n * GWEI; net.priority = 5_000n * GWEI
  const hot = await send(ethereum).catch((e) => e)
  check('A11 an RPC asking 50,000 gwei a gas (5,000 priority) gets the ceilings: 1,000 gwei max, 100 gwei priority',
    hot?.request?.maxFeePerGas === 1_000n * GWEI && hot?.request?.maxPriorityFeePerGas === 100n * GWEI,
    hot?.message ?? `${hot?.request?.maxFeePerGas} / ${hot?.request?.maxPriorityFeePerGas}`)
  check('A11b ...and the fee shown is what those ceilings allow (21,000 gas × 1,000 gwei = 0.021 ETH)', hot?.feeWei === 21_000n * 1_000n * GWEI, String(hot?.feeWei))
  net.baseFee = 1n * GWEI; net.priority = GWEI / 100n
  const calm = await send(ethereum).catch((e) => e)
  check('A11c a market fee under the ceilings is used as quoted, with headroom (control)', calm?.request?.maxFeePerGas < 1_000n * GWEI && calm?.request?.maxPriorityFeePerGas === GWEI / 100n, calm?.message ?? String(calm?.request?.maxFeePerGas))
  net.baseFee = undefined; net.priority = undefined; net.balance = 10n ** 16n
  // An explorer that never answers can't hold a lookup open (review 2026-10-30)
  {
    const realFetch = globalThis.fetch
    const savedDeadline = evm.evmTuning.explorerTimeoutMs
    evm.evmTuning.explorerTimeoutMs = 40
    const asked = []
    globalThis.fetch = (url, init) => {
      asked.push(String(url))
      return new Promise((_, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal.reason))
        setTimeout(() => reject(new Error('no deadline: the mock gave up')), 1_500)
      })
    }
    const t0 = Date.now()
    const h = await rejects(() => evm.fetchEvmHistory(base, key.address))
    const d = await rejects(() => evm.fetchDetectedTokens(base, key.address))
    const took = Date.now() - t0
    check('A12 an explorer that never answers: the history and token lookups give up at their deadline, as failed lookups',
      h !== null && d !== null && took < 1_000 && !/no deadline/.test(`${h.message} ${d.message}`) && asked.length === 3 && asked.every((u) => u.startsWith(base.blockscoutBase)),
      `${took} ms: ${h?.message?.slice(0, 50)} / ${d?.message?.slice(0, 30)}`)
    check('A12b the deadline is 20 seconds in the wallet', savedDeadline === 20_000)
    // one list answers, the other hangs (Base's explorer, live 2026-10-30)
    globalThis.fetch = (url, init) => {
      if (String(url).includes('/token-transfers')) {
        return new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal.reason)))
      }
      return Promise.resolve(json({ items: [{ hash: '0x' + 'ab'.repeat(32), value: '5', from: { hash: key.address }, to: { hash: '0x' + '11'.repeat(20) }, timestamp: '2026-10-30T00:00:00Z', status: 'ok' }] }))
    }
    const half = await evm.fetchEvmHistory(base, key.address)
    check('A12c when one of the explorer\'s two lists can\'t be read, the rows that could be are kept and the list is marked partial',
      half.length === 1 && half.partial === true && half[0].hash === '0x' + 'ab'.repeat(32), `${half.length} rows, partial ${half.partial}`)
    globalThis.fetch = (url) => Promise.resolve(json({ items: [] }))
    const whole = await evm.fetchEvmHistory(base, key.address)
    check('A12d a list read whole isn\'t', whole.partial === undefined)
    // JSON of its own with a 200 holds no list: it was read as one with nothing in it (review 2026-12-24)
    const row = { hash: '0x' + 'ab'.repeat(32), value: '5', from: { hash: key.address }, to: { hash: '0x' + '11'.repeat(20) }, timestamp: '2026-10-30T00:00:00Z', status: 'ok' }
    const noList = []
    for (const [what, answer] of Object.entries({ 'words of its own': { message: 'Too many requests' }, 'no items': {}, 'items that are no list': { items: 'none' }, null: null })) {
      globalThis.fetch = (url) => Promise.resolve(json(String(url).includes('/token-transfers') ? answer : { items: [row] }))
      const one = await evm.fetchEvmHistory(base, key.address).catch((e) => e)
      globalThis.fetch = () => Promise.resolve(json(answer))
      const both = await evm.fetchEvmHistory(base, key.address).catch((e) => e)
      const tokens = await evm.fetchDetectedTokens(base, key.address).catch((e) => e)
      if (!(one.length === 1 && one.partial === true && both instanceof Error && tokens instanceof Error)) noList.push(`${what}: ${one.length ?? one.message} rows, partial ${one.partial}; both ${both.length ?? 'refused'}; tokens ${tokens.length ?? 'refused'}`)
    }
    check('A12e an answer of the explorer\'s with no list in it is a lookup that failed, for the activity and for the other tokens: read as an empty one it emptied the card with no word of it', noList.length === 0, noList.join(' | '))
    evm.evmTuning.explorerTimeoutMs = savedDeadline
    globalThis.fetch = realFetch
  }
  key.zero()
}

// BL22: an RPC that hung is passed over while another of the chain's answers
{
  evm.evmTuning.rpcTimeoutMs = 150
  evm.evmTuning.rpcDownMs = 5_000
  const realFetch = globalThis.fetch
  // Node lets the program end while only a deadline's own timer is left; a page has no such end
  const awake = setInterval(() => {}, 50)
  const asked = []
  globalThis.fetch = (url, init) => {
    asked.push(String(url))
    if (String(url).includes('hang.invalid')) {
      return new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal.reason)))
    }
    const body = JSON.parse(init.body)
    return Promise.resolve(new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: '0x10' }), { status: 200, headers: { 'content-type': 'application/json' } }))
  }
  const chain = { ...evm.EVM_CHAINS.base, id: 'hang-test', rpcs: ['https://hang.invalid', 'https://ok.invalid'] }
  const c = evm.getEvmClient(chain)
  const ADDR = '0x9858EfFD232B4033E47d90003D41EC34EcaEda94'
  let t = Date.now()
  const b1 = await c.getBalance({ address: ADDR }).catch((e) => e)
  const d1 = Date.now() - t
  const before = asked.length
  t = Date.now()
  const b2 = await c.getBalance({ address: ADDR }).catch((e) => e)
  const d2 = Date.now() - t
  check('A8 the first call through an RPC that hangs waits out its timeout, then the next RPC answers', b1 === 16n && d1 >= 140, `${b1} in ${d1} ms`)
  check('A8b later calls pass the hung RPC over and go straight to the next (bug audit 2026-10-27, BL22)', b2 === 16n && d2 < 100 && !asked.slice(before).some((u) => u.includes('hang')), `${b2} in ${d2} ms`)
  const solo = evm.getEvmClient({ ...evm.EVM_CHAINS.base, id: 'hang-solo', rpcs: ['https://hang.invalid'] })
  await solo.getBalance({ address: ADDR }).catch(() => null)
  const n = asked.length
  await solo.getBalance({ address: ADDR }).catch(() => null)
  check('A8c a chain whose only RPC hung still asks it (nothing else to try)', asked.length > n && asked.at(-1).includes('hang'))

  // One that sends its headers and then nothing: viem stops its clock at the
  // headers, so the wallet waited for the rest without end, the next RPC was
  // never asked, and the card and the send form stood still (review
  // 2026-12-24). A browser says the deadline ran out in the middle of an
  // answer in one of two ways: newer Chrome with the deadline's own
  // TimeoutError, Safari and older Chrome with an AbortError.
  const stalled = []
  for (const [browser, cut] of [['Chrome', (signal) => signal.reason], ['Safari', () => new DOMException('Fetch is aborted', 'AbortError')]]) {
    const stalls = []
    const STALL = `https://stall.invalid/${browser}`
    globalThis.fetch = async (url, init) => {
      stalls.push(String(url))
      const body = JSON.parse(init.body)
      if (!String(url).includes('stall.invalid')) return new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: '0x10' }), { status: 200, headers: { 'content-type': 'application/json' } })
      return new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('{"jsonrpc":"2.0",'))
          init?.signal?.addEventListener('abort', () => controller.error(cut(init.signal)))
        },
      }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    const within = (p, ms) => Promise.race([p.catch((e) => e), new Promise((r) => setTimeout(() => r('still waiting'), ms))])
    const pair = evm.getEvmClient({ ...evm.EVM_CHAINS.base, id: `stall-test-${browser}`, rpcs: [STALL, 'https://ok.invalid'] })
    t = Date.now()
    const s1 = await within(pair.getBalance({ address: ADDR }), 3_000)
    const took = Date.now() - t
    const at = stalls.length
    const s2 = await within(pair.getBalance({ address: ADDR }), 3_000)
    const passed = !stalls.slice(at).some((u) => u.includes('stall'))
    const alone = await within(evm.getEvmClient({ ...evm.EVM_CHAINS.base, id: `stall-solo-${browser}`, rpcs: [STALL] }).getBalance({ address: ADDR }), 3_000)
    const says = evm.evmErrorText(alone, evm.EVM_CHAINS.base)
    stalled.push({ browser, next: s1 === 16n && took >= 140 && took < 2_000 && s2 === 16n, passed, says: alone instanceof Error ? says : String(alone), card: alone instanceof Error ? evm.evmBalanceErrorText(alone, evm.EVM_CHAINS.base) : '', saw: `${browser}: ${s1?.message ?? s1} in ${took} ms, then ${s2?.message ?? s2}` })
  }
  check('A8d a server that sends its headers and then nothing is given up at the same deadline, and the next answers, whichever of the two errors the browser makes of it', stalled.length === 2 && stalled.every((x) => x.next), stalled.map((x) => x.saw).join(' | '))
  check('A8e ...and is passed over like one that hung, in either (Safari\'s wasn\'t: every request waited the whole deadline again, about 75 seconds before a USDC send could be reviewed)', stalled.every((x) => x.passed), stalled.filter((x) => !x.passed).map((x) => x.browser).join())
  check('A8f ...and where it is the only one, the wallet says it couldn\'t reach the network, on the form and on the card, in either ("Fetch is aborted" stood there)',
    stalled.every((x) => /^Couldn't reach the Base network right now\. Your coins are safe/.test(x.says) && x.card.startsWith("Couldn't reach the Base network")), stalled.map((x) => `${x.browser}: ${x.says.slice(0, 80)} / ${x.card.slice(0, 80)}`).join(' | '))

  // A browser with no AbortSignal.timeout (Safari before 16): viem's own clock
  // gives a hung server up, and it is passed over all the same.
  {
    const deadline = Object.getOwnPropertyDescriptor(AbortSignal, 'timeout')
    delete AbortSignal.timeout
    try {
      const seen = []
      globalThis.fetch = (url, init) => {
        seen.push(String(url).includes('old-hang') ? 'hung' : 'good')
        if (String(url).includes('old-hang')) return new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('Fetch is aborted', 'AbortError'))))
        const body = JSON.parse(init.body)
        return Promise.resolve(new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: '0x10' }), { status: 200, headers: { 'content-type': 'application/json' } }))
      }
      const older = evm.getEvmClient({ ...evm.EVM_CHAINS.base, id: 'old-safari', rpcs: ['https://old-hang.invalid', 'https://ok.invalid'] })
      const limit = (p) => Promise.race([p.catch((e) => e), new Promise((r) => setTimeout(() => r('still waiting'), 3_000))])
      t = Date.now()
      const o1 = await limit(older.getBalance({ address: ADDR }))
      const took = Date.now() - t
      const o2 = await limit(older.getBalance({ address: ADDR }))
      check('A8h in a browser that has no such deadline to give (Safari before 16) a hung server is given up by viem\'s own clock, the next answers, and it is passed over after that', !('timeout' in AbortSignal) && o1 === 16n && took >= 140 && o2 === 16n && seen.join() === 'hung,good,good', `${o1?.message ?? o1} in ${took} ms, then ${o2?.message ?? o2}: ${seen.join()}`)
    } finally {
      Object.defineProperty(AbortSignal, 'timeout', deadline)
    }
  }

  // A server passed over when the device's clock is put back: its minute
  // would have lasted until the clock caught up, and with the other one
  // refusing (a limit, an outage) the chain couldn't be read at all.
  {
    const realNow = Date.now
    let offset = 24 * 3600_000 // past any pause an earlier check left
    Date.now = () => realNow() + offset
    try {
      const seen = []
      let firstDown = true
      globalThis.fetch = async (url, init) => {
        seen.push(String(url).includes('first') ? 'first' : 'second')
        if (String(url).includes('first') && firstDown) throw new TypeError('Failed to fetch')
        const body = JSON.parse(init.body)
        const answer = String(url).includes('first') ? { result: '0x10' } : { error: { code: -32005, message: 'limit exceeded' } }
        return new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, ...answer }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      const c2 = evm.getEvmClient({ ...evm.EVM_CHAINS.base, id: 'clock-back', rpcs: ['https://first.invalid', 'https://second.invalid'] })
      await c2.getBalance({ address: ADDR }).catch(() => null)
      firstDown = false
      seen.length = 0
      const resting = await c2.getBalance({ address: ADDR }).then((v) => v, () => 'failed')
      const restingAsked = seen.includes('first')
      offset -= 3600_000
      seen.length = 0
      const after = await c2.getBalance({ address: ADDR }).then((v) => v, () => 'failed')
      check('A8g a server that dropped out when the clock is put back an hour is asked again, not in an hour: the chain couldn\'t be read for as long, with the other server refusing', resting === 'failed' && !restingAsked && after === 16n && seen[0] === 'first', `resting: ${resting}; after: ${after}, asked ${seen.join(' ')}`)
    } finally {
      Date.now = realNow
    }
  }
  clearInterval(awake)
  globalThis.fetch = realFetch
  evm.evmTuning.rpcTimeoutMs = 15_000
  evm.evmTuning.rpcDownMs = 60_000
}

// ===========================================================================
// B. TRON — a mock TronGrid that builds honest raw transactions
const varint = (n) => {
  const out = []
  let v = BigInt(n)
  for (;;) {
    const b = Number(v & 0x7fn)
    v >>= 7n
    if (v > 0n) out.push(b | 0x80)
    else { out.push(b); break }
  }
  return out
}
const len = (num, bytes) => [...varint((num << 3) | 2), ...varint(bytes.length), ...Array.from(bytes)]
const vint = (num, n) => [...varint(num << 3), ...varint(n)]
const cat = (...parts) => Uint8Array.from(parts.flatMap((p) => Array.from(p)))
const str = (s) => Array.from(new TextEncoder().encode(s))
const addrB = (a) => hexToBytes(tron.tronAddressToHex(a))
const anyWrap = (typeNum, url, inner) => cat(vint(1, typeNum), len(2, cat(len(1, str(url)), len(2, inner))))
let counter = 0
const top = (contract, extra = []) => {
  const now = Date.now() + counter++
  return cat(len(1, hexToBytes('aabb')), len(4, hexToBytes('0011223344556677')), vint(8, now + 60_000), len(11, contract), vint(14, now), extra)
}
const TRON_SR = 'TJvaAeFb8Lykt9RQcVyyTFN2iDvGMuyD4M' // the one representative the mock lists
let posted429 = false // B12m: from when on a broadcast is refused
const tn = {
  accounts: {}, // address -> { balance } | undefined (never activated)
  usdt: {}, // address -> units
  energyUsed: 64285,
  ret: 'SUCCESS',
  energyFee: 100,
  resources: {},
  bodies: [],
}
const tronFetch = async (url, init) => {
  const path = new URL(String(url)).pathname
  const body = init?.body ? JSON.parse(String(init.body)) : {}
  tn.bodies.push({ path, body })
  if (path === '/wallet/getaccount') {
    const a = tn.accounts[body.address]
    return json(a ? { address: body.address, ...a } : {})
  }
  if (path === '/wallet/getchainparameters') {
    return json({ chainParameter: [
      { key: 'getTransactionFee', value: 1000 }, { key: 'getEnergyFee', value: tn.energyFee },
      { key: 'getCreateAccountFee', value: 100000 }, { key: 'getCreateNewAccountFeeInSystemContract', value: 1000000 },
    ] })
  }
  if (path === '/wallet/getaccountresource') return json(tn.resources[body.address] ?? {})
  if (path === '/wallet/triggerconstantcontract') {
    if (body.function_selector === 'balanceOf(address)') {
      const owner = body.owner_address
      return json({ result: { result: true }, constant_result: [BigInt(tn.usdt[owner] ?? 0).toString(16).padStart(64, '0')] })
    }
    return json({ result: { result: true }, energy_used: tn.energyUsed, transaction: { ret: [{ ret: tn.ret }] } })
  }
  if (path === '/wallet/createtransaction') {
    const raw = top(anyWrap(1, 'type.googleapis.com/protocol.TransferContract', cat(len(1, addrB(body.owner_address)), len(2, addrB(body.to_address)), vint(3, body.amount))))
    return json({ raw_data: {}, raw_data_hex: bytesToHex(raw), txID: bytesToHex(sha256(raw)), visible: true })
  }
  if (path === '/wallet/triggersmartcontract') {
    const data = hexToBytes('a9059cbb' + body.parameter)
    const raw = top(anyWrap(31, 'type.googleapis.com/protocol.TriggerSmartContract', cat(len(1, addrB(body.owner_address)), len(2, addrB(body.contract_address)), len(4, data))), vint(18, body.fee_limit))
    return json({ result: { result: true }, transaction: { raw_data: {}, raw_data_hex: bytesToHex(raw), txID: bytesToHex(sha256(raw)) } })
  }
  if (path === '/wallet/getReward') {
    if (tn.reward === 'fail') return new Response('{"Error":"request rate exceeded"}', { status: 429 })
    return json(tn.reward ?? { reward: 0 })
  }
  if (path === '/wallet/listwitnesses') {
    return json({ witnesses: [{ address: TRON_SR, voteCount: 9, url: 'https://representative.example' }] })
  }
  if (path.endsWith('/transactions/trc20')) {
    if (tn.trc20 === 'fail') return new Response('{"Error":"request rate exceeded"}', { status: 429 })
    if (tn.trc20 === 'odd') return json({ message: 'Service degraded' })
    return json({ data: tn.trc20 ?? [] })
  }
  if (path.endsWith('/transactions')) {
    if (tn.native === 'fail') return new Response('{"Error":"request rate exceeded"}', { status: 429 })
    if (tn.native === 'odd') return json({ message: 'Service degraded' })
    return json({ data: tn.native ?? [] })
  }
  return json({ Error: `mock: unhandled ${path}` })
}

console.log('--- B. TRON balances and fees ---')
{
  globalThis.fetch = tronFetch
  const appPace = { ...tron.tronTuning } // B12
  const noPace = { gapMs: 0, countMs: 0 }
  Object.assign(tron.tronTuning, noPace)
  const CH = tron.TRON_CHAINS.tron
  const key = tron.deriveTronKey(MN)
  const ME = key.address
  const TO = 'TJvaAeFb8Lykt9RQcVyyTFN2iDvGMuyD4M'
  const INACTIVE = 'TRmZH7sn1PkHk5zW4fk2AEzywkE4PTbFmh'

  tn.usdt[INACTIVE] = 201_980_000
  const held = await tron.getTronUsdtBalance(CH, INACTIVE)
  check('B1 USDT held by a never-activated address is read from the contract (201.98, not 0)', held === 201_980_000n)

  const usdt = (amount = 1_000_000n) => tron.prepareTronSend(CH, key, 'usdt', TO, amount)
  tn.accounts[ME] = { balance: 20_000_000 }
  tn.accounts[TO] = { balance: 1 }
  tn.usdt[ME] = 50_000_000
  tn.energyUsed = 64285
  tn.bodies.length = 0
  const p1 = await usdt().catch((e) => e)
  const smart = tn.bodies.find((b) => b.path === '/wallet/triggersmartcontract')
  check('B2 USDT to an existing holder: 64 285 energy × 100 sun + 350 bytes of bandwidth = 6.7785 TRX (the old estimate said ~27 and refused a 20-TRX wallet)',
    p1?.estimatedFeeSun === 6_778_500n, String(p1?.estimatedFeeSun ?? p1?.message))
  check('B2b ...and the fee cap is 30 TRX (half again the energy cost, never below 30)', p1?.feeLimitSun === 30_000_000n && smart?.body.fee_limit === 30_000_000)

  tn.energyUsed = 130285
  tn.accounts[ME] = { balance: 10_000_000 }
  const r3 = await rejects(() => usdt())
  check('B3 a fresh recipient (130 285 energy) costs about 13.3785 TRX, and a 10-TRX wallet is told so', /about 13\.3785 TRX/.test(r3?.message ?? ''), r3?.message?.slice(0, 80))

  tn.accounts[ME] = { balance: 1_000_000 }
  tn.resources[ME] = { EnergyLimit: 200_000, EnergyUsed: 0, freeNetLimit: 600, freeNetUsed: 0 }
  const p4 = await usdt().catch((e) => e)
  check("B4 a staker with spare energy and bandwidth pays nothing extra, so 1 TRX is enough (the old code ignored staking and refused)", p4?.estimatedFeeSun === 0n, String(p4?.estimatedFeeSun ?? p4?.message))
  tn.resources[ME] = {}

  tn.accounts[ME] = { balance: 100_000_000 }
  tn.energyFee = 420
  tron.clearTronPriceCache()
  const p5 = await usdt().catch((e) => e)
  check('B5 if governance raised energy back to 420 sun, the cap grows with the estimate (82.0796 TRX), so the send cannot run out of energy',
    p5?.feeLimitSun === 82_079_550n && p5?.estimatedFeeSun === 54_719_700n + 350_000n, `${p5?.feeLimitSun} / ${p5?.estimatedFeeSun ?? p5?.message}`)
  // partly staked at that price: 100 000 energy spare, 30 285 burned. The cap
  // covers ALL the energy (java-tron counts staked energy against it too);
  // sized from the burn (12.7 TRX → the 30 TRX floor = 71 428 energy) it ran out
  tn.resources[ME] = { EnergyLimit: 100_000, EnergyUsed: 0 }
  const p5b = await usdt().catch((e) => e)
  check('B5b ...and a partly staked account\'s cap still covers all 130 285 energy, not just the part it burns (review 2026-10-28)',
    p5b?.feeLimitSun === 82_079_550n && p5b?.estimatedFeeSun === 30_285n * 420n + 350_000n, `${p5b?.feeLimitSun} / ${p5b?.estimatedFeeSun ?? p5b?.message}`)
  tn.resources[ME] = { EnergyLimit: 200_000, EnergyUsed: 0 }
  tn.energyFee = 1200
  tron.clearTronPriceCache()
  const r5c = await rejects(() => usdt())
  check('B5c a staker whose energy at the price would need a cap above 150 TRX is told energy is too expensive, not signed to fail', /unusually expensive/.test(r5c?.message ?? ''), r5c?.message?.slice(0, 70))
  tn.resources[ME] = {}
  tn.energyFee = 2000
  tron.clearTronPriceCache()
  const r6 = await rejects(() => usdt())
  check('B6 abnormally expensive network (a cap above 150 TRX would be needed): refused, not signed with a huge cap', /unusually high/.test(r6?.message ?? ''), r6?.message?.slice(0, 70))
  tn.energyFee = 100
  tron.clearTronPriceCache()

  tn.ret = 'REVERT'
  const r7 = await rejects(() => usdt())
  check('B7 a test run the USDT contract refuses is refused (it would fail on chain and still burn TRX)', /refused this transfer in a test run/.test(r7?.message ?? ''), r7?.message?.slice(0, 70))
  tn.ret = 'SUCCESS'

  const trx = (to) => tron.prepareTronSend(CH, key, 'trx', to, 1_000_000n)
  tn.accounts[ME] = { balance: 50_000_000 }
  const NEWBIE = 'TXtrbmfwZ2LxtoCveEhZT86fTss1w8rwJE'
  const t1 = await trx(NEWBIE).catch((e) => e)
  check('B8 TRX to an address that does not exist yet costs the account-creation fees (1.1 TRX)', t1?.createsAccount === true && t1?.estimatedFeeSun === 1_100_000n, String(t1?.estimatedFeeSun ?? t1?.message))
  tn.accounts[NEWBIE] = { address: undefined, message: 'Service degraded' }
  const t1b = await trx(NEWBIE).catch((e) => e)
  delete tn.accounts[NEWBIE]
  check('B8e ...while an answer that says nothing of it is no word that it doesn\'t exist: the review isn\'t made, and nothing calls a used address new (review 2026-12-24)', t1b instanceof Error && /^Couldn't read an account on TRON right now\./.test(t1b.message), t1b instanceof Error ? t1b.message : `creates an account: ${t1b.createsAccount}`)
  tn.resources[ME] = { freeNetLimit: 600, freeNetUsed: 100 }
  const t2 = await trx(TO).catch((e) => e)
  check('B8b TRX to an existing account with spare free bandwidth costs nothing', t2?.estimatedFeeSun === 0n)
  tn.resources[ME] = { freeNetLimit: 600, freeNetUsed: 600 }
  const t3 = await trx(TO).catch((e) => e)
  check('B8c ...and with none spare, 270 bytes at the chain price (0.27 TRX)', t3?.estimatedFeeSun === 270_000n)
  tn.resources[ME] = { freeNetLimit: 600, freeNetUsed: 400, NetLimit: 1000, NetUsed: 800 }
  const t3b = await trx(TO).catch((e) => e)
  check('B8d 200 free + 200 staked bytes spare don\'t cover 270: a transaction draws on one pool, never both (review 2026-10-28)', t3b?.estimatedFeeSun === 270_000n, String(t3b?.estimatedFeeSun ?? t3b?.message))
  tn.resources[ME] = {}

  // BM23: where nothing comes back
  tn.accounts[ME] = { balance: 50_000_000 }
  tn.usdt[ME] = 10_000_000
  const refused = async (to, asset = 'usdt') => (await tron.prepareTronSend(CH, key, asset, to, 1_000_000n).catch((e) => e))?.message ?? ''
  check('B9 USDT to the USDT contract itself is refused before signing (bug audit 2026-10-27, BM23)', /token contract itself/.test(await refused(CH.usdt.contract)))
  check('B9b ...and anything to the zero address', /zero address/.test(await refused('T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb')) && /zero address/.test(await refused('T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb', 'trx')))
  const CONTRACT = tron.hexAddrToBase58('41' + 'ab'.repeat(20))
  tn.accounts[CONTRACT] = { type: 'Contract' }
  const toContract = await tron.prepareTronSend(CH, key, 'usdt', CONTRACT, 1_000_000n).catch((e) => e)
  check('B9c another contract is allowed but flagged for the review (as on EVM)', toContract?.recipientIsContract === true, toContract?.message)
  const toWallet = await tron.prepareTronSend(CH, key, 'usdt', TO, 1_000_000n).catch((e) => e)
  check('B9d a wallet is not flagged', toWallet?.recipientIsContract === false, toWallet?.message)
  delete tn.accounts[CONTRACT]

  // BM24 + BM22: history
  const trc = (id, from, to, value) => ({ transaction_id: id.repeat(32), from, to, value, token_info: { address: CH.usdt.contract }, block_timestamp: 1_760_000_000_000 })
  const nat = (id, from, to, amount) => ({ txID: id.repeat(32), block_timestamp: 1_760_000_100_000, raw_data: { contract: [{ type: 'TransferContract', parameter: { value: { owner_address: tron.tronAddressToHex(from), to_address: tron.tronAddressToHex(to), amount } } }] }, ret: [{ contractRet: 'SUCCESS' }] })
  tn.trc20 = [trc('a1', ME, TO, '5000000'), trc('a2', ME, 'TPoisonxxxxxxxxxxxxxxxxxxxxxxxxxxxx', '0')]
  tn.native = [nat('b1', TO, ME, 2_000_000)]
  const h1 = await tron.fetchTronHistory(CH, ME)
  check('B10 a zero-value TRC-20 transfer (poisoning bait) is not history; real rows are (BM24)', h1.map((t) => t.id.slice(0, 2)).sort().join() === 'a1,b1', h1.map((t) => t.id).join())
  tn.trc20 = 'fail'
  const h2 = await tron.fetchTronHistory(CH, ME, h1)
  check('B11 a rate-limited half keeps its previous rows (BM22): USDT rows survive while TRX is re-read', h2.map((t) => t.id.slice(0, 2)).sort().join() === 'a1,b1', h2.map((t) => t.id).join())
  tn.trc20 = [trc('a1', ME, TO, '5000000')]
  tn.native = 'fail'
  const h2b = await tron.fetchTronHistory(CH, ME, h1)
  check('B11a ...and the other way round: TRX rows survive while USDT is re-read', h2b.map((t) => t.id.slice(0, 2)).sort().join() === 'a1,b1', h2b.map((t) => t.id).join())
  check('B11e ...and either way the list says it is partial: a new payment in the half that failed can be missing, so the card says some activity couldn\'t load and the next poll reads it again (audit 2026-12-16, engines-3); a list read whole is not partial',
    h2.partial === true && h2b.partial === true && h1.partial === undefined, `${h2.partial} / ${h2b.partial} / ${h1.partial}`)
  tn.trc20 = 'odd'
  tn.native = [nat('b1', TO, ME, 2_000_000)]
  const h2c = await tron.fetchTronHistory(CH, ME, h1).catch((e) => e)
  tn.trc20 = [trc('a1', ME, TO, '5000000')]
  tn.native = 'odd'
  const h2d = await tron.fetchTronHistory(CH, ME, h1).catch((e) => e)
  tn.trc20 = 'odd'
  const h2e = await tron.fetchTronHistory(CH, ME, h1).catch((e) => e)
  delete tn.trc20
  delete tn.native
  const h2f = await tron.fetchTronHistory(CH, ME, h1)
  const ids = (h) => (h instanceof Error ? 'refused' : `${h.map((t) => t.id.slice(0, 2)).sort().join()}${h.partial === true ? ' partial' : ''}`)
  check('B11g an answer with no list in it is a half that failed, not one with nothing in it: its rows stand, and the card says some activity couldn\'t load (review 2026-12-24); an empty list is one read whole',
    ids(h2c) === 'a1,b1 partial' && ids(h2d) === 'a1,b1 partial' && ids(h2e) === 'refused' && ids(h2f) === '', [h2c, h2d, h2e, h2f].map(ids).join(' / '))
  tn.native = 'fail'
  tn.trc20 = 'fail'
  const h3 = await tron.fetchTronHistory(CH, ME, h1).catch((e) => e)
  check('B11b both halves failing is an error (the caller keeps what it had)', h3 instanceof Error)
  check('B11c ...and a 429 reads in plain words, marked as a rate limit', /busy \(too many requests/.test(h3?.message ?? '') && h3?.rateLimited === true, h3?.message)
  delete tn.trc20
  delete tn.native
  // BL29, BL35: a failed USDT send is history; ids are checked
  const usdtCall = (amountUnits, to) => 'a9059cbb' + '0'.repeat(24) + tron.tronAddressToHex(to).slice(2) + amountUnits.toString(16).padStart(64, '0')
  tn.native = [
    { txID: 'c1'.repeat(32), block_timestamp: 1_760_000_200_000, ret: [{ contractRet: 'OUT_OF_ENERGY' }],
      raw_data: { contract: [{ type: 'TriggerSmartContract', parameter: { value: { owner_address: tron.tronAddressToHex(ME), contract_address: tron.tronAddressToHex(CH.usdt.contract), data: usdtCall(7_000_000n, TO) } } }] } },
    { txID: 'c2'.repeat(32), block_timestamp: 1_760_000_300_000, ret: [{ contractRet: 'SUCCESS' }],
      raw_data: { contract: [{ type: 'TriggerSmartContract', parameter: { value: { owner_address: tron.tronAddressToHex(ME), contract_address: tron.tronAddressToHex(CH.usdt.contract), data: usdtCall(1n, TO) } } }] } },
    { ...nat('b1', TO, ME, 2_000_000), txID: '../../#evil' },
  ]
  tn.trc20 = []
  const h4 = await tron.fetchTronHistory(CH, ME)
  const failedRow = h4.find((t) => t.id === 'c1'.repeat(32))
  check('B13 a USDT send that failed on chain shows as a failed send of its amount to its recipient (it never showed; BL29)',
    failedRow?.failed === true && failedRow.asset === 'usdt' && failedRow.amount === -7_000_000n && failedRow.counterparty === TO, JSON.stringify(failedRow, (_, v) => (typeof v === 'bigint' ? String(v) : v)))
  check('B13b a successful contract call is not listed from the native feed (TRC-20 history covers it), and an id that isn\'t a txid is dropped (BL35)',
    !h4.some((t) => t.id === 'c2'.repeat(32)) && !h4.some((t) => t.id.includes('evil')), h4.map((t) => t.id.slice(0, 6)).join())
  delete tn.native
  delete tn.trc20
  check('B14 a tron: code with a query still gives its address (BL34)', tron.parseTronScanned(`tron:${TO}?amount=5`).address === TO && tron.parseTronScanned(`tron://${TO}`).address === TO)

  // BL33: MAX
  tn.accounts[ME] = { balance: 50_000_000 }
  tn.resources[ME] = { freeNetLimit: 600, freeNetUsed: 600 }
  const mx = await tron.prepareTronSend(CH, key, 'trx', TO, 0n, { sendMax: true }).catch((e) => e)
  check('B15 TRX MAX sends everything after this send\'s own network cost (BL33)', mx?.amount === 50_000_000n - 270_000n && mx?.estimatedFeeSun === 270_000n, mx?.message ?? String(mx?.amount))
  tn.usdt[ME] = 12_345_678
  const mu = await tron.prepareTronSend(CH, key, 'usdt', TO, 0n, { sendMax: true }).catch((e) => e)
  check('B15b USDT MAX sends the whole USDT balance', mu?.amount === 12_345_678n, mu?.message ?? String(mu?.amount))
  tn.resources[ME] = {}

  const { readFileSync } = await import('node:fs')
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
  const modal = readFileSync(new URL('../src/components/TronSendModal.tsx', import.meta.url), 'utf8')
  const stakeModal = readFileSync(new URL('../src/components/TronStakeModal.tsx', import.meta.url), 'utf8')
  check('B16 the TRON stake overview names the representative a vote goes to, and the review says what a vote replaces (BL30)',
    /Vote all for \{/.test(stakeModal) && /This replaces your current votes/.test(stakeModal))
  check('B16b a reload shows its own loading screen and lands on the overview only if nothing else started (BL31)',
    /setStep\(\{ kind: 'loading' \}\)\n    Promise\.all\(\[fetchTronStake/.test(stakeModal) && /cur\.kind === 'loading' \? \{ kind: 'overview' \} : cur/.test(stakeModal))
  check('B16c a TRON review left open past TRON_REVIEW_FRESH_MS is built again before signing — send and stake (BL32); the send form has MAX (BL33)',
    tron.TRON_REVIEW_FRESH_MS === 45_000 && /Date\.now\(\) - step\.at > TRON_REVIEW_FRESH_MS \? handleContinue\(true\)/.test(modal) && /Date\.now\(\) - step\.at > TRON_REVIEW_FRESH_MS \? runPrepare\(step\.redo, true\)/.test(stakeModal) && /setSendMax\(\(v\) => !v\)/.test(modal))
  // The app's own pace with TronGrid (BM22), on a clock that moves only when a
  // wait ends, so a busy machine changes nothing.
  const tronstake = await import('../src/lib/tronstake.ts')
  const what = (path) => path.split('/').pop()
  const shownTimes = (sent, from = 0) => sent.map((r) => `${what(r.path)} ${r.at - from}`).join(', ')
  const later = (ms) => new Promise((r) => setTimeout(r, ms))
  /** `run` at the app's own pace; `answer` stands in for the service. `sent` lists what went out, and when. */
  const atOwnPace = (run, answer = tronFetch, pace = appPace) =>
    onVirtualClock(async (clock) => {
      const sent = []
      globalThis.fetch = (url, init) => {
        sent.push({ path: new URL(String(url)).pathname, at: clock.elapsed() })
        return answer(url, init, clock)
      }
      Object.assign(tron.tronTuning, pace)
      try {
        return await run({ clock, sent })
      } finally {
        await later(60_000) // the line's own waits end here: one this clock dropped would hold the line for good
        Object.assign(tron.tronTuning, noPace)
        globalThis.fetch = tronFetch
      }
    })
  tn.accounts[ME] = { balance: 50_000_000 }
  tn.accounts[TO] = { balance: 1 }
  tn.usdt[ME] = 12_345_678
  Object.assign(tn, { energyUsed: 64_285, energyFee: 100, ret: 'SUCCESS', resources: {}, native: [], trc20: [] })
  // as App's refresh, the Stake screen and the send form ask
  const reads = {
    card: async () => {
      await Promise.all([tron.getTronAccount(CH, ME), tron.getTronUsdtBalance(CH, ME)])
      return (await tron.fetchTronHistory(CH, ME)).partial !== true
    },
    stake: async () => {
      const [view, list] = await Promise.all([tronstake.fetchTronStake(CH, ME), tronstake.fetchTronWitnesses(CH)])
      return view.unclaimedReward === 0n && list.length === 1
    },
    // a test run that couldn't be made costs the dearer guess: 131,000 energy, not 64,285
    usdt: async () => (await tron.prepareTronSend(CH, key, 'usdt', TO, 1_000_000n)).estimatedFeeSun < 7_000_000n,
    trx: async () => (await tron.prepareTronSend(CH, key, 'trx', TO, 1_000_000n)).amount === 1_000_000n,
  }
  const paced = await atOwnPace(async ({ clock, sent }) => {
    await reads.card()
    const card = shownTimes(sent)
    await later(5_000)
    let from = clock.elapsed()
    sent.length = 0
    await reads.stake()
    const stake = shownTimes(sent, from)
    await later(5_000)
    from = clock.elapsed()
    sent.length = 0
    const lists = tron.fetchTronHistory(CH, ME)
    await later(100)
    await Promise.all([lists, tron.getTronAccount(CH, ME)])
    return { card, stake, ahead: shownTimes(sent, from) }
  })
  check('B12 a TronGrid list (the card\'s TRX and USDT transfers, the Stake screen\'s representatives) goes out a full second after any other request, and node calls 350 ms apart: a list 350 ms after a node call was refused, "Some activity couldn\'t load", on most refreshes (2.9.3)',
    appPace.gapMs === 350 && appPace.countMs === 1_000 && paced.card === 'getaccount 0, triggerconstantcontract 350, transactions 1350, trc20 2350' && paced.stake === 'getaccount 0, getReward 350, listwitnesses 1350',
    `card: ${paced.card}; Stake screen: ${paced.stake}`)
  check('B12a ...and a node call a form waits on goes ahead of the lists still waiting, a second after one that has gone out',
    paced.ahead === 'transactions 0, getaccount 1000, trc20 2000', paced.ahead)
  // When the service counts a request isn't known here: it is after it went out and before its answer.
  const answeredAfter = (ms, run) => atOwnPace(async ({ sent }) => (await run().catch(() => {}), shownTimes(sent)), async (url, init) => (await later(ms), tronFetch(url, init)))
  const four = () => Promise.all([1, 2, 3, 4].map(() => tron.getTronAccount(CH, ME)))
  const far = { card: await answeredAfter(400, reads.card), four: await answeredAfter(400, four) }
  check('B12b ...a second counted from the answer: with answers 400 ms away a list waits until a second after the last one, and the fourth of four node calls until a second after the first one\'s',
    far.card === 'getaccount 0, triggerconstantcontract 350, transactions 1750, trc20 3150' && far.four === 'getaccount 0, getaccount 350, getaccount 700, getaccount 1400', `${far.card}; ${far.four}`)
  const hanging = { card: await answeredAfter(60_000, () => tron.fetchTronHistory(CH, ME)), four: await answeredAfter(60_000, four) }
  const failing = await atOwnPace(async ({ sent }) => (await tron.fetchTronHistory(CH, ME).catch(() => {}), shownTimes(sent)), async () => {
    await later(200)
    throw new TypeError('Load failed')
  })
  check('B12b2 ...while one that gets no answer holds up the others for five seconds, not until its own deadline, and one that fails for a second after it did',
    hanging.card === 'transactions 0, trc20 5000' && hanging.four === 'getaccount 0, getaccount 350, getaccount 700, getaccount 5000' && failing === 'transactions 0, trc20 1200', `${hanging.card}; ${hanging.four}; ${failing}`)
  // The rule the queues share: no wait grows, or vanishes, with the device's clock.
  {
    const clockMoved = (by, when) => atOwnPace(async ({ clock, sent }) => {
      await reads.card()
      const from = clock.elapsed()
      sent.length = 0
      await Promise.all([reads.card(), reads.stake(), later(when).then(() => clock.put(by))])
      return shownTimes(sent, from)
    })
    const still = await clockMoved(0, 0)
    const other = []
    for (const by of [-30 * 60_000, 30 * 60_000]) {
      for (const when of [0, 100, 1_200, 2_500]) if ((await clockMoved(by, when)) !== still) other.push(`${by / 60_000} min at ${when} ms`)
    }
    check('B12c with the device\'s clock put back half an hour, or forward, whenever that falls, every TRON request goes out at the very moment it would have: none waits longer and none goes sooner (every one waited half an hour more; 2.9.3)',
      other.length === 0 && still.split(', ').length === 7 && still.startsWith('getaccount 1000, '), other.join('; ') || still)
  }

  // TronGrid's limit as it has answered since 2026-11-23: credits counted by the second of ITS clock,
  // which a run here starts `phase` ms into; then five seconds of refusing everything, the time left
  // named in whole seconds. `away(n)` is how long the nth request takes to get there, and its answer back.
  const CREDITS = { trc20: 200, transactions: 160, listwitnesses: 150, getchainparameters: 20 }
  const tooMany = (seconds) => new Response(`{"Error":"request credit rate exceeded the allowed_credit(300 credits\\/s), and the query server is suspended for ${seconds} s. To obtain higher request quotas"}`, { status: 429 })
  /** `others`: credits something else on this internet connection uses up in each of the first seconds. */
  const metered = (phase, away, others = []) => {
    const seen = { asked: 0, refused: 0 }
    let second = -1
    let used = 0
    let until = 0
    const answer = async (url, init, clock) => {
      const way = away(seen.asked++)
      await later(way)
      const now = clock.elapsed() + phase
      if (Math.floor(now / 1_000) !== second) {
        second = Math.floor(now / 1_000)
        used = others[second] ?? 0
      }
      const cost = CREDITS[what(new URL(String(url)).pathname)] ?? 80
      if (now >= until && used + cost > 300) until = now + 5_000
      const refused = now < until
      if (refused) seen.refused++
      else used += cost
      const res = refused ? tooMany(Math.floor((until - now) / 1_000)) : await tronFetch(url, init)
      await later(way)
      return res
    }
    return { seen, answer }
  }
  const ways = {
    'answers 40 ms away': () => 20,
    'answers 0.3 s away': () => 150,
    'answers 20 to 380 ms away, by turns': (n) => (n % 2 ? 190 : 10),
    'a connection 0.6 s in opening': (n) => (n < 2 ? 600 - 350 * n : 40),
    'a connection 1.5 s in opening': (n) => (n < 3 ? 1_500 - 350 * n : 40),
  }
  /** Every flow, from every tenth of a second and every distance: how many runs saw a refusal, and which didn't end whole. */
  const against = async (flows, { pace = appPace, others } = {}) => {
    const out = { runs: 0, refused: 0, short: [] }
    for (const [distance, away] of Object.entries(ways)) {
      for (let phase = 0; phase < 1_000; phase += 100) {
        for (const [name, flow] of Object.entries(flows)) {
          const service = metered(phase, away, others)
          const whole = await atOwnPace(flow, service.answer, pace).catch((e) => e)
          out.runs++
          if (service.seen.refused > 0) out.refused++
          if (whole !== true) out.short.push(`${name}, ${distance}, from .${phase / 100}${whole instanceof Error ? `: ${whole.message.slice(0, 60)}` : ''}`)
        }
      }
    }
    return out
  }
  const said = (r) => `${r.refused} of ${r.runs} refused, ${r.short.length} not whole${r.short.length > 0 ? `: ${r.short.slice(0, 2).join(' | ')}` : ''}`
  const { card, stake, usdt: usdtSend, trx: trxSend } = reads
  const afresh = (send) => () => (tron.clearTronPriceCache(), send()) // the network's prices are asked for, not remembered
  const screens = { card, stake, 'card and Stake screen at once': async () => (await Promise.all([card(), stake()])).every(Boolean) }
  const sends = { usdt: usdtSend, 'usdt, prices asked': afresh(usdtSend), trx: trxSend, 'trx, prices asked': afresh(trxSend) }
  const lists = await against(screens)
  check('B12d so the service never refuses the card or the Stake screen, from any point of a second and however far away or slow to open the connection is (300 credits a second: a node call 80, a list 150 to 200)',
    lists.runs === 150 && lists.refused === 0 && lists.short.length === 0, said(lists))
  const formsToo = await against(sends)
  check('B12e ...nor a TRX or USDT send being prepared', formsToo.runs === 200 && formsToo.refused === 0 && formsToo.short.length === 0, said(formsToo))
  const asBefore = await against(screens, { pace: { gapMs: 350, countMs: 0 } })
  check('B12f ...where a list 350 ms after a node call, as in 2.9.3, is refused more often than not (what B12d is worth)', asBefore.refused > asBefore.runs / 2, said(asBefore))
  const crowded = await against({ ...screens, ...sends }, { others: [240, 240, 240] })
  check('B12g ...and with something else on the same internet connection using up most of the first seconds, another window of the wallet say, a refusal costs a wait and no more: the card, the Stake screen and the sends all come whole, a USDT send at its right cost',
    crowded.refused > crowded.runs / 2 && crowded.short.length === 0, said(crowded))

  // A refusal that names its pause: one more try after it, for a lookup, once.
  const refusing = (which, seconds = 5) => (url, init) => (which(what(new URL(String(url)).pathname)) ? Promise.resolve(tooMany(seconds)) : tronFetch(url, init))
  const once = (name) => { let left = 1; return (path) => path === name && left-- > 0 }
  const again = await atOwnPace(async ({ sent }) => ({ whole: await reads.card(), sent: shownTimes(sent) }), refusing(once('transactions')))
  check('B12h a list the service refuses is asked for once more after the pause it names and a second (it counts down in whole ones), and nothing at all goes out before that: the card\'s activity is whole',
    again.whole === true && again.sent === 'getaccount 0, triggerconstantcontract 350, transactions 1350, trc20 7350, transactions 8350', again.sent)
  const lateRefusal = await atOwnPace(async ({ sent }) => {
    const [a, u] = await Promise.all([tron.getTronAccount(CH, ME), tron.getTronUsdtBalance(CH, ME)])
    return { read: a.balance === 50_000_000n && u === 12_345_678n, sent: shownTimes(sent) }
  }, (() => {
    let asked = 0
    return async (url, init) => {
      const n = ++asked
      if (n > 2) return tronFetch(url, init)
      await later(500)
      return tooMany(n === 1 ? 5 : 4)
    }
  })())
  check('B12i ...a request that was out already when the pause was named is part of it: its own refusal (4 s left) neither cuts the pause short nor counts as a second one, and each is asked once more',
    lateRefusal.read && lateRefusal.sent === 'getaccount 0, triggerconstantcontract 350, getaccount 6500, triggerconstantcontract 6850', lateRefusal.sent)
  const goesOn = await atOwnPace(async ({ clock, sent }) => {
    const form = await tron.prepareTronSend(CH, key, 'usdt', TO, 1_000_000n).catch((e) => e)
    const first = { at: clock.elapsed(), sent: shownTimes(sent), form }
    const next = await tron.getTronAccount(CH, ME).catch((e) => e)
    const nextAt = clock.elapsed()
    await later(60_000) // a lookup that hadn't given up would go out as a later pause ends, with no one waiting for it
    return { ...first, next, nextAt, all: sent.length }
  }, refusing(() => true))
  const busyWords = (e) => e instanceof Error && /busy \(too many requests just now\)\. Your coins are safe/.test(e.message) && e.rateLimited === true
  check('B12j ...and a service that goes on refusing gets one request after its pause, not one for each of a send form\'s: they give up together, and the form says so after 6 seconds, not half a minute; the next lookup waits out the rest of that pause and is asked once, and nothing more goes out in the minute after',
    busyWords(goesOn.form) && goesOn.at === 6_000 && goesOn.sent === 'getaccount 0, triggerconstantcontract 6000' && busyWords(goesOn.next) && goesOn.nextAt === 12_000 && goesOn.all === 3,
    `${goesOn.sent}; said at ${goesOn.at} ms; the next at ${goesOn.nextAt} ms, ${goesOn.all} requests in all`)
  const notWaited = {}
  for (const [name, refusal] of Object.entries({ 'none named': () => new Response('{"Error":"request rate exceeded"}', { status: 429 }), '6 s': () => tooMany(6) })) {
    notWaited[name] = await atOwnPace(async ({ clock, sent }) => {
      const e = await tron.getTronAccount(CH, ME).catch((x) => x)
      return `${busyWords(e) ? 'busy' : 'something else'} at ${clock.elapsed()} ms after ${sent.length}`
    }, async () => refusal())
  }
  check('B12k ...and a refusal that names no pause, or one longer than the 5 s TronGrid gives, is said at once and not asked again (a payment would wait it out with its minute running)',
    Object.values(notWaited).every((x) => x === 'busy at 0 ms after 1'), Object.entries(notWaited).map((x) => x.join(': ')).join('; '))
  {
    const during = (by) => atOwnPace(async ({ clock, sent }) => {
      await Promise.all([reads.card(), later(3_000).then(() => clock.put(by))])
      return shownTimes(sent)
    }, refusing(once('transactions')))
    const [still, back, on] = [await during(0), await during(-30 * 60_000), await during(30 * 60_000)]
    check('B12l ...a pause ends when it would have with the device\'s clock put back or forward during it', still === again.sent && back === still && on === still, `${back} / ${on}`)
  }
  // A broadcast is never sent again by the pace; what became of it is the ledger's to find out (check-pending L2f).
  const posted = await atOwnPace(async ({ clock, sent }) => {
    const broadcast = () => tron.tronCall(CH, '/wallet/broadcasttransaction', {}).then((r) => (r.result === true ? 'taken' : 'odd'), (e) => (busyWords(e) ? 'busy' : 'odd'))
    const [lookup, , held] = await Promise.all([tron.getTronAccount(CH, ME).then(() => 'read'), tron.getTronUsdtBalance(CH, ME), broadcast()])
    const first = shownTimes(sent)
    await later(5_000)
    const from = clock.elapsed()
    sent.length = 0
    posted429 = true
    const refused = await broadcast()
    const at = clock.elapsed() - from
    await later(20_000)
    return { lookup, held, first, refused, at, second: shownTimes(sent, from) }
  }, (() => {
    let left = 1
    return (url, init) => {
      const path = what(new URL(String(url)).pathname)
      if (path === 'broadcasttransaction') return Promise.resolve(posted429 ? tooMany(5) : json({ result: true }))
      return left-- > 0 ? Promise.resolve(tooMany(5)) : tronFetch(url, init)
    }
  })())
  check('B12m a broadcast waits out a pause already running (it could only be refused), then goes ahead of the lookups that were waiting before it, since its transaction\'s minute is running; and one that is refused itself is never sent again: the sender is told at once, whatever pause is named',
    posted.lookup === 'read' && posted.held === 'taken' && posted.first === 'getaccount 0, broadcasttransaction 6000, triggerconstantcontract 6350, getaccount 6700' && posted.refused === 'busy' && posted.at === 0 && posted.second === 'broadcasttransaction 0',
    `${posted.first}; then ${posted.second}, ${posted.refused} at ${posted.at} ms`)
  // two at once, the first of them refused after a pause both have waited out
  const heldTwice = await atOwnPace(async ({ sent }) => {
    const became = (asked) => asked.then(() => 'answered', (e) => (busyWords(e) ? 'busy' : 'odd'))
    const broadcast = () => became(tron.tronCall(CH, '/wallet/broadcasttransaction', {}))
    const [lookup, first, second] = await Promise.all([became(tron.getTronAccount(CH, ME)), broadcast(), broadcast()])
    return { lookup, first, second, sent: shownTimes(sent) }
  }, (() => {
    let asked = 0
    return async () => (++asked <= 2 ? tooMany(5) : json({ result: true }))
  })())
  check('B12n ...and one still waiting is never given up on, as a lookup is at a second pause: its sender would read "may still go through" of a payment the wallet had not sent',
    heldTwice.lookup === 'busy' && heldTwice.first === 'busy' && heldTwice.second === 'answered' && heldTwice.sent === 'getaccount 0, broadcasttransaction 6000, broadcasttransaction 12000', JSON.stringify(heldTwice))
  // The test run of a USDT send is asked for in vain, then the service answers again (review 2026-12-25): the
  // form went on without it, to a review at twice the cost that said nothing of a transfer the contract refuses.
  const noRun = await atOwnPace(async ({ sent }) => {
    const form = await tron.prepareTronSend(CH, key, 'usdt', TO, 1_000_000n).catch((e) => e)
    return { form, sent: shownTimes(sent) }
  }, (url, init) => (what(new URL(String(url)).pathname) === 'triggerconstantcontract' && JSON.parse(String(init.body)).function_selector.startsWith('transfer') ? Promise.resolve(tooMany(5)) : tronFetch(url, init)))
  check('B12o a USDT send whose test run the service refuses, and refuses again after its pause, says that the service is busy and shows no review',
    busyWords(noRun.form) && noRun.sent.split('triggerconstantcontract').length === 4 && !/triggersmartcontract/.test(noRun.sent), `${noRun.form?.message ?? `a review at ${tron.formatTron(noRun.form.estimatedFeeSun)} TRX`}; ${noRun.sent}`)
  // The rest of the line's rules, which nothing held (review 2026-12-25).
  {
    const ends = {}
    for (const [name, fails] of Object.entries({ 'no answer': () => Promise.reject(new TypeError('Load failed')), 'an error of the node\'s': () => Promise.resolve(json({ Error: 'class java.lang.NullPointerException : null' })), 'HTTP 503': () => Promise.resolve(new Response('unavailable', { status: 503 })) })) {
      globalThis.fetch = (url, init) => (what(new URL(String(url)).pathname) === 'triggerconstantcontract' && JSON.parse(String(init.body)).function_selector.startsWith('transfer') ? fails() : tronFetch(url, init))
      ends[name] = await tron.prepareTronSend(CH, key, 'usdt', TO, 1_000_000n).then((p) => String(p.estimatedFeeSun), (e) => e.message)
    }
    globalThis.fetch = tronFetch
    check('B12p ...where one that can\'t be made at all (no answer, an error, HTTP 503) still brings the review up, at the costly guess: 131,000 energy and 350 bytes, 13.45 TRX', Object.values(ends).every((x) => x === '13450000'), JSON.stringify(ends))
    globalThis.fetch = async () => new Response(new ReadableStream({ start: (c) => c.error(new TypeError('network error')) }), { status: 429 })
    const cut = await tron.getTronAccount(CH, ME).catch((e) => e)
    globalThis.fetch = tronFetch
    check('B12q a refusal whose text breaks off is a refusal all the same', busyWords(cut), String(cut?.message ?? cut))
  }
  {
    const beside = async (first, run) => atOwnPace(async ({ sent }) => {
      const reading = first()
      await later(800)
      await Promise.all([reading, tron.tronCall(CH, '/wallet/broadcasttransaction', {})])
      return shownTimes(sent)
    }, run)
    const slow = async (url, init) => (await later(400), /broadcast/.test(String(url)) ? json({ result: true }) : tronFetch(url, init))
    const full = await beside(() => Promise.all([1, 2, 3].map(() => tron.getTronAccount(CH, ME))), slow)
    const list = await beside(() => tron.tronCall(CH, `/v1/accounts/${ME}/transactions?limit=1`), slow)
    check('B12r a broadcast asked for while the second is full (three node calls out, or a list) waits for room as every request does: sent into it, the service refuses it, and "may still go through" stands over a payment nobody has', full === 'getaccount 0, getaccount 350, getaccount 700, broadcasttransaction 1400' && list === 'transactions 0, broadcasttransaction 1400', `${full}; ${list}`)
    const NILE = tron.TRON_CHAINS['tron-nile']
    const apart = await atOwnPace(async ({ sent }) => {
      const practice = tron.getTronAccount(NILE, ME).catch(() => null)
      await later(100)
      await tron.getTronAccount(CH, ME)
      const real = shownTimes(sent)
      await practice
      return real
    }, (() => { let n = 0; return (url, init) => (String(url).includes('nile') && n++ === 0 ? Promise.resolve(tooMany(5)) : tronFetch(url, init)) })())
    check('B12s each network has a line of its own: a pause on the practice network holds up nothing on the real one', apart === 'getaccount 0, getaccount 100', apart)
    // two lookups for two addresses, each answered its own way
    const other = tron.hexAddrToBase58('41' + '33'.repeat(20))
    const mine = (a) => tron.getTronAccount(CH, a).then(() => 'read', (e) => (busyWords(e) ? 'busy' : e.message))
    let refusals = 0
    const alone = await atOwnPace(async ({ sent }) => `${(await Promise.all([mine(other), mine(ME)])).join()}, ${sent.length} sent`, (url, init) => {
      if (JSON.parse(String(init.body)).address === other) return Promise.resolve(new Response('too many', { status: 429 }))
      return refusals++ === 0 ? Promise.resolve(tooMany(5)) : tronFetch(url, init)
    })
    check('B12t a refusal that names no pause is that request\'s alone: it takes no second try from the one behind it', alone === 'busy,read, 3 sent', alone)
    const asked = { [other]: 0, [ME]: 0 }
    const afterPause = await atOwnPace(async () => `${(await Promise.all([mine(other), mine(ME)])).join()}, asked ${asked[other]} and ${asked[ME]} times`, async (url, init) => {
      const who = JSON.parse(String(init.body)).address
      const time = ++asked[who]
      if (who === other && time === 1) await later(2_000)
      return time < (who === ME ? 2 : 4) ? tooMany(0) : tronFetch(url, init)
    })
    check('B12u ...and one that comes in once the pause is over is asked again once, not twice', afterPause === 'busy,read, asked 2 and 2 times', afterPause)
    const longWait = await atOwnPace(async ({ sent }) => {
      const answered = tron.getTronAccount(CH, ME)
      await later(100)
      await Promise.all([answered, tron.tronCall(CH, `/v1/accounts/${ME}/transactions?limit=1`)])
      return shownTimes(sent)
    }, async (url, init) => { if (/getaccount/.test(String(url))) await later(4_500); return tronFetch(url, init) })
    check('B12v a list waits the whole second after an answer that took 4.5 seconds: 5,500 ms, not the 5,000 of a request with no answer', longWait === 'getaccount 0, transactions 5500', longWait)
  }
  // A browser runs the timers of a tab hidden for minutes late: one that another timer started, a minute late.
  // Every TRON request waited one out, a card's check took three minutes, and a payment that had come in was
  // often listed only once the tab was looked at again (review 2026-12-25).
  {
    let world // the network's own time, where nothing runs late
    const hidden = await atOwnPace(async ({ clock, sent }) => {
      const plain = globalThis.setTimeout
      world = (ms) => new Promise((r) => plain(r, ms))
      let inTimer = false
      globalThis.setTimeout = (f, ms, ...a) => plain(() => { inTimer = true; try { f(...a) } finally { inTimer = false } }, inTimer ? Math.max(ms, 60_000) : ms)
      try {
        const whole = await new Promise((done, failed) => setTimeout(() => reads.card().then(done, failed), 0)) // a timer begins it, as it does a poll
        return { whole, at: clock.elapsed(), sent: shownTimes(sent) }
      } finally {
        globalThis.setTimeout = plain
      }
    }, async (url, init) => (await world(120), tronFetch(url, init)))
    check('B12w in a tab hidden for minutes, where a timer that another timer started runs a minute late, a card\'s four lookups take seconds, not three minutes', hidden.whole === true && hidden.at < 5_000, `${hidden.at} ms: ${hidden.sent}`)
    const spaced = await atOwnPace(async ({ sent }) => {
      await tron.getTronAccount(CH, ME)
      await later(900)
      await Promise.all([tron.getTronAccount(CH, ME), tron.getTronAccount(CH, ME)])
      return shownTimes(sent)
    })
    check('B12w2 ...and node calls keep their 350 ms though an earlier one\'s second ends between two of them', spaced === 'getaccount 0, getaccount 900, getaccount 1250', spaced)
  }
  {
    const { lockSecureStore } = await import('../src/lib/securestore.ts')
    const locked = await atOwnPace(async ({ sent }) => {
      const before = Promise.all([tron.getTronAccount(CH, ME), tron.getTronUsdtBalance(CH, ME), tron.fetchTronHistory(CH, ME)]).then(() => 'read', (e) => e.message)
      await later(100)
      lockSecureStore()
      const next = tron.getTronAccount(CH, TO) // what an unlock asks for right after
      return { before: await before, next: (await next)?.balance, sent: shownTimes(sent) }
    })
    check('B12x lookups still waiting when the wallet is locked are never asked, and give their turns to what an unlock asks for right after', locked.before === 'The wallet was locked before this was looked up.' && locked.next === 1n && locked.sent === 'getaccount 0, getaccount 350', JSON.stringify(locked, (_, v) => (typeof v === 'bigint' ? String(v) : v)))
    // ...to the end of the line, the lists with them; and one refused with a pause, whether the wallet is locked while
    // it is out or while it sits the pause out (nothing noticed either rule broken; second look 2026-12-31)
    const became = (asked) => asked.then(() => 'read', (e) => e.message)
    const toTheEnd = await atOwnPace(async ({ sent }) => {
      const list = (what) => became(tron.tronCall(CH, `/v1/accounts/${ME}/transactions${what}?limit=1`))
      const all = Promise.all([became(tron.getTronAccount(CH, ME)), became(tron.getTronUsdtBalance(CH, ME)), list(''), list('/trc20'), became(tron.tronCall(CH, '/wallet/broadcasttransaction', {}))])
      await later(100)
      lockSecureStore()
      const ends = await all
      await later(60_000)
      return { ends, sent: shownTimes(sent) }
    }, (url, init) => (/broadcast/.test(String(url)) ? Promise.resolve(json({ result: true })) : tronFetch(url, init)))
    const never = 'The wallet was locked before this was looked up.'
    check('B12x2 ...the lists among them too, while a payment confirmed before the lock still goes out, once', toTheEnd.ends.join() === ['read', never, never, never, 'read'].join() && toTheEnd.sent === 'getaccount 0, broadcasttransaction 350', JSON.stringify(toTheEnd))
    const refusedThenLocked = {}
    for (const [when, ms] of Object.entries({ 'while it is out': 100, 'while it sits out the pause': 2_000 })) {
      refusedThenLocked[when] = await atOwnPace(async ({ sent }) => {
        const lookup = became(tron.getTronAccount(CH, ME))
        await later(ms)
        lockSecureStore()
        const end = await lookup
        await later(60_000)
        return `${end} ${shownTimes(sent)}`
      }, async () => (await later(400), tooMany(5)))
    }
    check('B12x3 ...nor is one the service refused asked again once the wallet is locked, while it was out or while it sat out the pause', Object.values(refusedThenLocked).every((x) => x === `${never} getaccount 0`), JSON.stringify(refusedThenLocked))
    // a dropped lookup leaves nothing behind: neither its gap nor its room (a list's holds the line for five seconds)
    const cardAfter = (waiting) => atOwnPace(async ({ sent }) => {
      const card = (a) => Promise.all([tron.getTronAccount(CH, a), tron.getTronUsdtBalance(CH, a), tron.fetchTronHistory(CH, a)])
      const before = waiting ? became(card(ME)) : became(tron.getTronAccount(CH, ME))
      await later(100)
      lockSecureStore()
      const next = became(card(TO))
      await Promise.all([before, next])
      return `${await next}: ${shownTimes(sent)}`
    })
    const [afterMany, afterOne] = [await cardAfter(true), await cardAfter(false)]
    check('B12x4 ...and the card an unlock asks for right after comes as fast as if nothing had been waiting', afterMany === afterOne && afterMany.startsWith('read'), `${afterMany} | ${afterOne}`)
    const inits = []
    const deadlines = []
    const timeout = AbortSignal.timeout
    AbortSignal.timeout = (ms) => (deadlines.push(ms), timeout.call(AbortSignal, ms))
    globalThis.fetch = (url, init) => (inits.push(init), tronFetch(url, init))
    await tron.getTronAccount(CH, ME)
    await tron.fetchTronHistory(CH, ME)
    AbortSignal.timeout = timeout
    globalThis.fetch = tronFetch
    check('B12y every TRON request has a deadline of 15 seconds, and one with a body is a POST of JSON', inits.length === 3 && deadlines.join() === '15000,15000,15000' && inits.every((i) => i.signal instanceof AbortSignal && (i.body === undefined ? i.method === 'GET' : i.method === 'POST' && i.headers?.['Content-Type'] === 'application/json')), `${inits.length} requests, deadlines ${deadlines.join()}, ${inits.map((i) => i.method).join()}`)
  }

  // Audit 2026-12-16 (r2money2-2): a phrase restored from another wallet can hold Stake 1.0
  // and TRX it delegated to another account. The stake screen took voting power from the
  // account's own Stake 2.0 alone ("Votes cast 9500 / 500"), listed neither kind, and
  // offered no word on why Unstake couldn't free them. The chain counts both as power
  // (java-tron getAllTronPower); TRX others delegated to the account (acquired_*) is theirs.
  {
    const { createElement } = await import('react')
    const { renderToStaticMarkup } = await import('react-dom/server')
    const { TronStakePosition } = await import('../src/components/TronStakeModal.tsx')
    const shown = (view) => renderToStaticMarkup(createElement(TronStakePosition, { stake: view, onCheckAgain: () => {} })).replace(/<[^>]+>/g, ' ').replace(/&#x27;|&rsquo;/g, '’').replace(/\s+/g, ' ')
    const SR = 'TMadeUpRepresentative1111111111111'
    tn.accounts[ME] = {
      balance: 1_000_000_000,
      frozen: [{ frozen_balance: 2_000_000_000, expire_time: 1_660_000_000_000 }],
      account_resource: {
        frozen_balance_for_energy: { frozen_balance: 3_000_000_000, expire_time: 1_660_000_000_000 },
        delegated_frozenV2_balance_for_energy: 4_000_000_000,
        acquired_delegated_frozenV2_balance_for_energy: 8_000_000_000,
      },
      acquired_delegated_frozenV2_balance_for_bandwidth: 7_000_000_000,
      frozenV2: [{}, { type: 'ENERGY', amount: 500_000_000 }, { type: 'TRON_POWER' }],
      votes: [{ vote_address: SR, vote_count: 9_500 }],
    }
    const view = await tronstake.fetchTronStake(CH, ME).catch((e) => e)
    check('B16d the stake view takes voting power as the chain counts it: Stake 1.0 (5,000) and TRX delegated to another account (4,000) beside the account\'s own Stake 2.0 (500), so 9,500 votes use all 9,500 and none is spare; only the 500 is offered to Unstake (r2money2-2)',
      view?.powerTotal === 9_500n && view.powerUsed === 9_500n && view.stakedEnergy === 500_000_000n && view.stakedBandwidth === 0n &&
        view.legacyStaked === 5_000_000_000n && view.delegatedStaked === 4_000_000_000n && view.powerStaked === 0n,
      view?.message ?? `power ${view?.powerTotal}, used ${view?.powerUsed}, legacy ${view?.legacyStaked}, delegated ${view?.delegatedStaked}`)
    const text = view instanceof Error ? '' : shown(view)
    check('B16e ...and the overview lists each kind as what it is and says another wallet manages it: "Staked (Stake 1.0) 5000 TRX", "Delegated to other accounts 4000 TRX", "Votes cast 9500 / 9500"',
      /Staked \(Energy\) 500 TRX/.test(text) && /Staked \(Stake 1\.0\) 5000 TRX/.test(text) && /Delegated to other accounts 4000 TRX/.test(text) &&
        /Votes cast 9500 \/ 9500/.test(text) && /Kailah doesn’t manage Stake 1\.0 and TRX delegated to another account\. Your voting power counts all of it, and it stays yours: use the wallet you staked it with to unstake it or take it back\./.test(text) &&
        /<TronStakePosition stake=\{stake\} onCheckAgain=\{reload\} \/>/.test(stakeModal),
      text.slice(0, 300))
    // java-tron's three readings of power (getAllTronPower): with a snapshot of nothing
    // (old_tron_power -1) only stake for voting power alone counts, with one it is the
    // snapshot plus that stake; and votes past the power counted are never shown as "used / total"
    tn.accounts[ME] = { balance: 1, old_tron_power: -1, tron_power: { frozen_balance: 300_000_000 }, frozenV2: [{ type: 'TRON_POWER', amount: 200_000_000 }, { amount: 1_000_000_000 }], votes: [{ vote_address: SR, vote_count: 600 }] }
    const minusOne = await tronstake.fetchTronStake(CH, ME).catch((e) => e)
    tn.accounts[ME] = { balance: 1, old_tron_power: 700_000_000, frozenV2: [{ type: 'TRON_POWER', amount: 100_000_000 }, { amount: 1_000_000_000 }] }
    const snapshot = await tronstake.fetchTronStake(CH, ME).catch((e) => e)
    const over = minusOne instanceof Error ? '' : shown(minusOne)
    check('B16f ...old_tron_power -1: 300 + 200 TRX staked for voting power alone (500); a snapshot of 700: 700 + 100; 600 votes beside 500 read "Votes cast 600", and both kinds are listed (300 as Stake 1.0, 200 as voting power only) and left to the other wallet',
      minusOne?.powerTotal === 500n && snapshot?.powerTotal === 800n && minusOne.legacyStaked === 300_000_000n && minusOne.powerStaked === 200_000_000n &&
        /Votes cast 600 Unclaimed/.test(over) && !/600 \//.test(over) && /Staked \(voting power only\) 200 TRX/.test(over) &&
        /Kailah doesn’t manage Stake 1\.0 and stake for voting power alone\./.test(over),
      `${minusOne?.powerTotal ?? minusOne?.message} / ${snapshot?.powerTotal ?? snapshot?.message}; ${over.slice(0, 200)}`)
    tn.accounts[ME] = { balance: 20_000_000, frozenV2: [{ amount: 1_000_000_000 }], votes: [{ vote_address: SR, vote_count: 1_000 }] }
    // Found 2026-12-24: voting rewards that couldn't be read stood as "Unclaimed rewards 0 TRX", with no
    // word and no Claim button, on a position that earns.
    const rewards = {}
    for (const [name, says] of Object.entries({ refused: 'fail', 'an answer with no figure': { message: 'Service degraded' }, 'a figure in words': { reward: '5000000' }, none: { reward: 0 }, 'five TRX': { reward: 5_000_000 } })) {
      tn.reward = says
      const v = await tronstake.fetchTronStake(CH, ME)
      const text = shown(v)
      rewards[name] = `${v.unclaimedReward} ${/Unclaimed rewards (\S+(?: TRX)?)/.exec(text)?.[1]}${/Your unclaimed rewards couldn’t be read just now\. Any you have are safe; check again to see and claim them\. Check again/.test(text) ? ', and says so' : ''}`
    }
    delete tn.reward
    check('B16g voting rewards that couldn\'t be read are not 0: the Stake screen shows no figure, says so, and offers to check again; rewards read as none are "0 TRX", with nothing said',
      ['refused', 'an answer with no figure', 'a figure in words'].every((k) => rewards[k] === 'null —, and says so') && rewards.none === '0 0 TRX' && rewards['five TRX'] === '5000000 5 TRX',
      Object.entries(rewards).map((x) => x.join(': ')).join('; '))
    check('B16h ...and Claim stands only beside rewards that were read',
      /\{stake\.unclaimedReward !== null && stake\.unclaimedReward > 0n && \(\s*<button[^>]*\s*type="button"\s*className="btn btn-secondary"\s*onClick=\{\(\) => runPrepare\(\(\) => prepareClaimReward\(chain, tronKey\)\)\}/.test(stakeModal))
    const odd = {}
    for (const reward of [1.5, -1, 1e300]) {
      tn.reward = { reward }
      odd[reward] = await tronstake.fetchTronStake(CH, ME).then((v) => String(v.unclaimedReward), (e) => `the whole screen fails: ${e.message}`)
    }
    delete tn.reward
    check('B16i ...a figure that is no whole amount (1.5, -1, 1e300) is one that couldn\'t be read, and the rest of the screen stands', Object.values(odd).every((x) => x === 'null'), JSON.stringify(odd))
    const onCheckAgain = () => {}
    const buttons = []
    const walk = (n) => { if (Array.isArray(n)) n.forEach(walk); else if (n !== null && typeof n === 'object') { if (n.type === 'button') buttons.push(n); walk(n.props?.children) } }
    const position = (unclaimedReward) => TronStakePosition({ onCheckAgain, stake: { ...view, unclaimedReward } })
    walk(position(null))
    const unread = buttons.splice(0)
    walk(position(0n))
    check('B16j ..."Check again" is wired to the reload and stands nowhere else, and a screen reader hears the note', unread.length === 1 && unread[0].props.children === 'Check again' && unread[0].props.onClick === onCheckAgain && unread[0].props.type === 'button' && buttons.length === 0 &&
      /<div class="chain-note" role="status">/.test(renderToStaticMarkup(position(null))) && /<TronStakePosition stake=\{stake\} onCheckAgain=\{reload\} \/>/.test(stakeModal),
      `${unread.length} button(s), ${unread[0]?.props.onClick === onCheckAgain ? 'wired' : 'NOT wired'}; ${buttons.length} at none`)
    tn.accounts[ME] = { balance: 20_000_000 }
  }
  // What the node builds is compared with what was asked for before it is signed: the bytes, their id and, for a
  // stake action, that nothing rides along. Only a TRX send was held to it (check-sitedemo B; review 2026-12-25).
  {
    const E = 'type.googleapis.com/protocol.'
    const elsewhere = tron.hexAddrToBase58('41' + '22'.repeat(20)) // made up, as is the representative below
    const SR2 = tron.hexAddrToBase58('41' + '11'.repeat(20))
    const inner = {
      freeze: (o = {}) => anyWrap(o.type ?? 54, E + (o.url ?? 'FreezeBalanceV2Contract'), cat(len(1, addrB(o.owner ?? ME)), vint(2, o.amount ?? 5_000_000), vint(3, o.resource ?? 1))),
      unfreeze: (o = {}) => anyWrap(o.type ?? 55, E + (o.url ?? 'UnfreezeBalanceV2Contract'), cat(len(1, addrB(o.owner ?? ME)), vint(2, o.amount ?? 5_000_000), vint(3, o.resource ?? 1))),
      vote: (o = {}) => anyWrap(o.type ?? 4, E + (o.url ?? 'VoteWitnessContract'), cat(len(1, addrB(o.owner ?? ME)), ...(o.votes ?? [[TRON_SR, 7]]).map(([a, n]) => len(2, cat(len(1, addrB(a)), vint(2, n)))))),
      claim: (o = {}) => anyWrap(o.type ?? 13, E + (o.url ?? 'WithdrawBalanceContract'), cat(len(1, addrB(o.owner ?? ME)))),
      withdraw: (o = {}) => anyWrap(o.type ?? 56, E + (o.url ?? 'WithdrawExpireUnfreezeContract'), cat(len(1, addrB(o.owner ?? ME)))),
    }
    const ask = {
      freeze: () => tronstake.prepareFreeze(CH, key, 5_000_000n, 'ENERGY'),
      unfreeze: () => tronstake.prepareUnfreeze(CH, key, 5_000_000n, 'ENERGY'),
      vote: () => tronstake.prepareVote(CH, key, [{ address: TRON_SR, count: 7n }]),
      claim: () => tronstake.prepareClaimReward(CH, key),
      withdraw: () => tronstake.prepareWithdrawUnfrozen(CH, key),
    }
    const other = { owner: { owner: elsewhere } }
    const kind = { type: 2, url: 'TransferAssetContract' }
    const lies = {
      freeze: { ...other, amount: { amount: 6_000_000 }, resource: { resource: 0 }, 'an unstake': { type: 55, url: 'UnfreezeBalanceV2Contract' } },
      unfreeze: { ...other, amount: { amount: 4_999_999 }, resource: { resource: 0 }, 'a stake': { type: 54, url: 'FreezeBalanceV2Contract' } },
      vote: { ...other, representative: { votes: [[SR2, 7]] }, count: { votes: [[TRON_SR, 6]] }, 'one more vote': { votes: [[TRON_SR, 7], [SR2, 1]] }, 'another kind': kind },
      claim: { ...other, 'a withdrawal': { type: 56, url: 'WithdrawExpireUnfreezeContract' } },
      withdraw: { ...other, 'a claim': { type: 13, url: 'WithdrawBalanceContract' } },
    }
    const node = (contract, extra = [], id) => { const raw = top(contract, extra); globalThis.fetch = async () => json({ raw_data: {}, raw_data_hex: bytesToHex(raw), txID: id ?? bytesToHex(sha256(raw)), visible: true }) }
    /** Every answer in turn: the honest one must pass, every other be refused. */
    const held = async (name, prepare, honest, altered, passes) => {
      honest()
      const p = await prepare().catch((e) => e)
      const said = !(p instanceof Error) && p.txID === bytesToHex(sha256(hexToBytes(p.rawDataHex))) && passes(p) ? [] : [`${name}, honest: ${p.message ?? 'not as asked'}`]
      let refused = 0
      for (const [lie, set] of altered) {
        set()
        const r = await prepare().catch((e) => e)
        if (r instanceof Error && /refusing to sign/.test(r.message)) refused++
        else said.push(`${name}, ${lie}: ${r instanceof Error ? r.message : 'ready to sign'}`)
      }
      return { refused, said }
    }
    const stakes = []
    for (const [action, prepare] of Object.entries(ask)) {
      stakes.push(await held(action, prepare, () => node(inner[action]()), [
        ...Object.entries(lies[action]).map(([lie, o]) => [lie, () => node(inner[action](o))]),
        ['a fee limit', () => node(inner[action](), vint(18, 1_000_000))],
        ['a second contract', () => node(inner[action](), len(11, inner[action]()))],
        ['another id', () => node(inner[action](), [], 'ab'.repeat(32))],
        ['no bytes', () => { globalThis.fetch = async () => json({ result: true }) }],
      ], (p) => p.action === action && p.feeLimitSun === 0n))
    }
    const wrongStakes = stakes.flatMap((x) => x.said)
    const refusedStakes = stakes.reduce((n, x) => n + x.refused, 0)
    check('B17 a stake, unstake, vote, claim or withdrawal is signed only as asked: the honest bytes of all five pass, and another owner, amount, resource, representative, count, kind, a fee limit, a second contract, another id or no bytes at all are refused',
      refusedStakes === 37 && wrongStakes.length === 0, `${refusedStakes} refused; ${wrongStakes.slice(0, 4).join(' | ')}`)
    const usdtData = (to, amount) => hexToBytes('a9059cbb' + tron.tronAddressToHex(to).slice(2).padStart(64, '0') + BigInt(amount).toString(16).padStart(64, '0'))
    let lie = {}
    const lyingNode = async (url, init) => {
      const path = what(new URL(String(url)).pathname)
      const body = init?.body ? JSON.parse(String(init.body)) : {}
      const id = (raw) => lie.id ?? bytesToHex(sha256(raw))
      const more = lie.second ? [len(11, anyWrap(13, E + 'WithdrawBalanceContract', cat(len(1, addrB(ME)))))] : []
      if (path === 'createtransaction') {
        const raw = top(anyWrap(lie.type ?? 1, E + (lie.url ?? 'TransferContract'), cat(len(1, addrB(lie.owner ?? ME)), len(2, addrB(lie.to ?? TO)), vint(3, lie.amount ?? body.amount))), cat(...more, ...(lie.fee ? [vint(18, lie.fee)] : [])))
        return json({ raw_data: {}, raw_data_hex: bytesToHex(raw), txID: id(raw), visible: true })
      }
      if (path === 'triggersmartcontract') {
        const raw = top(anyWrap(lie.type ?? 31, E + (lie.url ?? 'TriggerSmartContract'), cat(len(1, addrB(lie.owner ?? ME)), len(2, addrB(lie.contract ?? CH.usdt.contract)), ...(lie.trx ? [vint(3, lie.trx)] : []), len(4, usdtData(lie.to ?? TO, lie.amount ?? 1_000_000)), ...(lie.token ? [vint(5, lie.token), vint(6, 1_000_001)] : []))), cat(...more, vint(18, lie.fee ?? body.fee_limit)))
        return json({ result: { result: true }, transaction: { raw_data: {}, raw_data_hex: bytesToHex(raw), txID: id(raw) } })
      }
      return tronFetch(url, init)
    }
    const sendLies = { 'another recipient': { to: elsewhere }, 'another amount': { amount: 2_000_000 }, 'another owner': { owner: elsewhere }, 'another fee limit': { fee: 149_000_000 }, 'a second contract': { second: true }, 'another kind': kind, 'another id': { id: 'ab'.repeat(32) } }
    const sends2 = []
    for (const [asset, own] of [['trx', {}], ['usdt', { 'another contract': { contract: elsewhere }, 'TRX sent along': { trx: 1_000_000 }, 'a token sent along': { token: 5 } }]]) {
      globalThis.fetch = lyingNode
      sends2.push(await held(asset, () => tron.prepareTronSend(CH, key, asset, TO, 1_000_000n), () => (lie = {}), Object.entries({ ...sendLies, ...own }).map(([name, l]) => [name, () => (lie = l)]), (p) => p.to === TO && p.amount === 1_000_000n))
    }
    globalThis.fetch = tronFetch
    const wrongSends = sends2.flatMap((x) => x.said)
    const refusedSends = sends2.reduce((n, x) => n + x.refused, 0)
    check('B17b a TRX or USDT send is signed only as asked: the honest bytes pass, and another recipient, amount, owner, kind, fee limit or id, a second contract, and for USDT another contract, or TRX or a token sent along, are refused',
      refusedSends === 17 && wrongSends.length === 0, `${refusedSends} refused; ${wrongSends.slice(0, 4).join(' | ')}`)
    globalThis.fetch = async () => json({ Error: 'class org.tron.core.exception.ContractValidateException : Made-up reason.' })
    const reasons = {}
    for (const [action, prepare] of Object.entries(ask)) reasons[action] = await prepare().then(() => 'built', (e) => e.message)
    globalThis.fetch = tronFetch
    check('B17c a stake action the node refuses to build says the node\'s reason alone, without its Java class', Object.values(reasons).every((x) => x === 'Made-up reason.'), JSON.stringify(reasons))
    // A live suite prints SKIP for what reads as a provider being down. Both refusals to sign name the network,
    // so check-tron would have skipped over a node that lies.
    const { NET_ISSUE } = await import('./_live.mjs')
    const words = async (answer) => { answer(); return ask.freeze().then(() => 'ready to sign', (e) => e.message) }
    const late = Date.now
    const lying = [
      await words(() => node(inner.freeze({ amount: 6_000_000 }))),
      await words(() => { Date.now = () => late() + 3_600_000; node(inner.freeze()); Date.now = late; }),
    ]
    const down = [
      await words(() => { globalThis.fetch = async () => { throw new TypeError('fetch failed') } }),
      await words(() => { globalThis.fetch = async () => new Response('', { status: 503 }) }),
      await words(() => { globalThis.fetch = async () => new Response('', { status: 429 }) }),
    ]
    globalThis.fetch = tronFetch
    check('B17d ...and a live suite reads what the wallet refused to sign (another amount, an expiry an hour away) as a failure, never as a service that is down, while no answer, a 503 and a refusal are read so',
      /refusing to sign/.test(lying[0]) && /Nothing was signed/.test(lying[1]) && !lying.some((t) => NET_ISSUE.test(t)) && down.every((t) => NET_ISSUE.test(t)),
      [...lying, ...down].map((t) => `${NET_ISSUE.test(t) ? 'SKIP' : 'FAIL'}: ${t.slice(0, 60)}`).join(' | '))
  }
  check('B11d the dashboard hands the previous rows to the refresh, and the TRON review warns about a contract recipient',
    /fetchTronHistory\(chain, key\.address, prev\.txs\)/.test(app) && /step\.prepared\.recipientIsContract === true/.test(modal))
  const refreshBody = (name, next) => app.slice(app.indexOf(`const refresh${name} = useCallback`), app.indexOf(next))
  const tronRefresh = refreshBody('Tron', 'const refreshAll')
  const solRefresh = refreshBody('Sol', 'const refreshTron = useCallback')
  check('B11f ...and counts a partial list as a failed lookup, TRON\'s and Solana\'s as EVM\'s (engines-3): a read that kept old rows no longer says it read them all',
    /const read = await lib\.fetchTronHistory\(chain, key\.address, prev\.txs\)/.test(tronRefresh) && /lookupFailed = read\.partial === true/.test(tronRefresh) && !/lookupFailed = false/.test(tronRefresh) &&
      /lookupFailed =\s*txsRes\.status === 'rejected' \|\| stakeRes\.status === 'rejected' \|\| txsRes\.value\.partial === true/.test(solRefresh),
    `${tronRefresh.length} / ${solRefresh.length} chars`)
  key.zero()
}

// ===========================================================================
// C. Typed amounts — the decimal comma (BH7) and exact fills (BH6)
console.log('--- C. typed amounts ---')
{
  const { readTypedAmount, formatTypedAmount } = await import('../src/lib/format.ts')
  const US = { decimal: '.', group: ',' }
  const DE = { decimal: ',', group: '.' }
  const FR = { decimal: ',', group: ' ' }
  const read = (s, local, d = 8) => readTypedAmount(s, d, 'BTC', '0.5', local)
  const amt = (s, local, d) => read(s, local, d).amount

  check('C1 a decimal comma reads as the decimal mark (Germany, France, and the US too)',
    amt('0,5', DE) === 50_000_000n && amt('1,25', FR) === 125_000_000n && amt('2,5', US) === 250_000_000n && amt(',5', DE) === 50_000_000n)
  check('C1b ...and so does a dot, everywhere (as before)', amt('0.5', DE) === 50_000_000n && amt('0.5', US) === 50_000_000n && amt('12.', US) === 1_200_000_000n && amt('.5', FR) === 50_000_000n)
  check('C1c a comma is the decimal mark where it is not the grouping mark, whatever follows', amt('1,234', DE) === 123_400_000n && amt('1,234', FR) === 123_400_000n)
  const amb = read('1,234', US)
  check('C2 "1,234" in the US could be a thousand: refused, with both readings offered', amb.amount === null && /could mean 1234 or 1\.234/.test(amb.error ?? '') && /1,2340/.test(amb.error ?? ''), amb.error ?? '')
  const ambDe = read('1.234', DE)
  check('C2b ...and "1.234" in Germany likewise', ambDe.amount === null && /could mean 1234 or 1,234/.test(ambDe.error ?? ''), ambDe.error ?? '')
  check('C2c a grouping shape needs a leading 1–9 and exactly three digits after: "0,123", "1,23", "1,2345" are decimals',
    amt('0,123', US) === 12_300_000n && amt('1,23', US) === 123_000_000n && amt('1,2345', US) === 123_450_000n)
  const two = read('1,234.5', US)
  check('C3 two marks ("1,234.5", "1.234,5", "1,234,567") are refused', two.amount === null && /without thousands separators/.test(two.error ?? '') && read('1.234,5', DE).amount === null && read('1,234,567', US).amount === null)
  check('C3b the hint uses this device\'s mark', /1234,5/.test(read('1.234,5', DE).error ?? '') && /1234\.5/.test(two.error ?? ''))
  check('C4 junk, spaces, signs and a bare mark are refused', ['abc', '1 000', '-1', '+1', '.', ',', '1e5', '0x10'].every((s) => read(s, US).amount === null && read(s, US).error !== null))
  check('C4b the plain-number hint is written the device\'s way', /like 0,5/.test(read('abc', DE).error ?? '') && /like 0\.5/.test(read('abc', US).error ?? ''))
  check('C5 more places than the asset has are refused, either mark', /at most 8 decimal places/.test(read('0,123456789', DE).error ?? '') && /at most 6/.test(readTypedAmount('1.1234567', 6, 'USDC', '1', US).error ?? ''))
  check('C6 zero is refused, an empty field is neither amount nor error', /more than zero/.test(read('0,0', DE).error ?? '') && read('  ', US).amount === null && read('', US).error === null)

  // every exact amount written into a field reads back unchanged, in every locale
  const samples = [1n, 9n, 10n, 123n, 1_000n, 123_456_789n, 1_234_000_000n, 10_250_000_000n, 1_000_000_000_000n, 999_999_999n]
  let roundTrip = true
  for (const local of [US, DE, FR, { decimal: '.', group: '’' }])
    for (const d of [6, 8, 9, 18])
      for (const v of samples) if (readTypedAmount(formatTypedAmount(v, d, local), d, 'X', '1', local).amount !== v) roundTrip = false
  check('C7 a filled amount (scanned request, Max) reads back exactly in every locale (the US, Germany, France, Switzerland)', roundTrip)
  check('C7b ...written with the device\'s mark, every digit kept', formatTypedAmount(123_456_789n, 9, DE) === '0,123456789' && formatTypedAmount(123_456_789n, 9, US) === '0.123456789')

  // the forms: every amount field reads through readTypedAmount, every fill through formatTypedAmount
  const { readFileSync } = await import('node:fs')
  const forms = ['SendModal', 'EvmSendModal', 'SolSendModal', 'SolSwapModal', 'SolStakeModal', 'TronSendModal', 'TronStakeModal', 'XSwapModal']
  const src = Object.fromEntries(forms.map((f) => [f, readFileSync(new URL(`../src/components/${f}.tsx`, import.meta.url), 'utf8')]))
  const notShared = forms.filter((f) => !/readTypedAmount\(amountStr,/.test(src[f]) || /\\d\*\\\.\?\\d\*/.test(src[f]) || /parseCoinAmount\(amountStr/.test(src[f]))
  check('C8 all eight amount fields parse through readTypedAmount (no private dot-only parser left)', notShared.length === 0, notShared.join(', '))
  const fills = forms.flatMap((f) => [...src[f].matchAll(/setAmountStr\(([^)]*\)?)\)/g)].map((m) => [f, m[1]]))
    .filter(([, arg]) => arg !== "''" && arg !== 'e.target.value')
  const badFills = fills.filter(([, arg]) => !arg.startsWith('formatTypedAmount('))
  check('C9 every programmatic fill writes the exact amount the device\'s way', fills.length >= 4 && badFills.length === 0, badFills.map((x) => x.join(': ')).join('; '))
  check('C10 the Solana send review and success screens show the exact amount (not 6 decimals)', /const fmtAmount = \(v: bigint\) => formatCoin\(v, decimals\)/.test(src.SolSendModal))
}

// ===========================================================================
// D. EVM after the 2026-10-27 audit's LOWs: error text, reverted rows, tiny
// fees, and the dashboard's alerts, history and errors
console.log('--- D. EVM: errors, history, display, alerts ---')
{
  const base = evm.EVM_CHAINS.base
  const OTHER_ADDR = '0x1111111111111111111111111111111111111111'
  const viemLike = Object.assign(new Error('HTTP request failed.\n\nStatus: 0\nURL: https://mainnet.base.org\nRequest body: {"method":"eth_sendRawTransaction","params":["0x02f8' + 'ab'.repeat(120) + '"]}\n\nVersion: viem@2.21.0'), { shortMessage: 'HTTP request failed.', name: 'HttpRequestError' })
  const t1 = evm.evmErrorText(viemLike, base)
  check('D1 a viem error reads as plain words: no URL, no request body, no signed bytes, no version (BL13)', /Couldn't reach the Base network/.test(t1) && !/https?:|0x02f8|viem@|Request body/.test(t1), t1)
  check('D1b a revert reads as the contract refusing in a test run', /refused this transfer in a test run/.test(evm.evmErrorText({ shortMessage: 'Execution reverted with reason: x.', message: 'Execution reverted...' })))
  const t2 = evm.evmErrorText(new Error('Something odd: 0x' + 'cd'.repeat(60) + ' at https://rpc.example/key'))
  check('D1c anything else keeps its first line, without a long hex blob or a URL', !/https?:/.test(t2) && !/cdcdcdcd/.test(t2) && /Something odd/.test(t2), t2)
  check('D1d our own one-line messages pass through unchanged', evm.evmErrorText(new Error('That is the zero address. Anything sent there is lost for good.')) === 'That is the zero address. Anything sent there is lost for good.')
  {
    const lost = new evm.EvmBroadcastError("The network didn't confirm it received this send (request timed out). It may still go through.", false)
    const ledger = await import('../src/lib/pending.ts')
    const waiting = new evm.EvmSendWaiting({ kind: 'evm', chainId: 8453, nonce: 3, hash: '0x' + '1'.repeat(64), to: OTHER_ADDR, ts: Date.now() }, `Your send from 3 minutes ago (to ${OTHER_ADDR.slice(0, 8)}…) on Arbitrum One`)
    const landed = new ledger.EarlierSendLanded({ kind: 'evm', chainId: 8453, nonce: 3, hash: '0x' + '1'.repeat(64), to: OTHER_ADDR, ts: Date.now() }, `Your send from 3 minutes ago (to ${OTHER_ADDR.slice(0, 8)}…) on Arbitrum One`)
    check('D1e the wallet\'s own warnings pass whole: a lost broadcast mentioning a timeout is not "your coins are safe", and "still waiting" / "went through" aren\'t cut (review 2026-10-28)',
      evm.evmErrorText(lost, base) === lost.message && evm.evmErrorText(waiting, base) === waiting.message && waiting.message.length > 200 && evm.evmErrorText(landed, base) === landed.message)
  }

  {
    // Review 2026-12-23: with no server answering, the cards showed viem's own message: 213
    // characters with the request in them, one word of 92, which left a 375 px screen at 536.
    // Every way two servers can fail a balance read, on made-up servers, all at once.
    const realFetch = globalThis.fetch
    const json = (body, status = 200) => new Response(JSON.stringify(body), { status })
    const says = (code, message) => (init) => {
      const asked = JSON.parse(init.body)
      const one = (q) => ({ jsonrpc: '2.0', id: q.id, error: { code, message } })
      return json(Array.isArray(asked) ? asked.map(one) : one(asked))
    }
    const down = () => { throw new TypeError('Failed to fetch') }
    const busy = () => json({ message: 'Too Many Requests' }, 429)
    const page = () => new Response('<html>busy</html>', { status: 200 })
    const nothing = () => new Response('', { status: 200 })
    const onlyCalls = (code) => (init) => (JSON.parse(init.body).method === 'eth_getBalance' ? json({ jsonrpc: '2.0', id: JSON.parse(init.body).id, result: '0x0' }) : says(code, 'Internal error')(init))
    const ways = {
      'both down': [down, down], 'busy, down': [busy, down], 'down, busy': [down, busy], 'both busy': [busy, busy], 'a page, down': [page, down], 'both a page': [page, page], 'both an empty answer': [nothing, nothing],
      'over its limit, down': [says(-32005, 'rate limited'), down], 'both over their limit': [says(-32005, 'x'), says(-32005, 'x')], 'both busy by code': [says(429, 'Too many requests'), says(-32016, 'over rate limit')],
      'both an internal error': [says(-32603, 'Internal error'), says(-32603, 'Internal error')], 'both behind the chain': [says(-32000, 'header not found'), says(-32000, 'header not found')],
      'both without the block': [says(-32001, 'x'), says(-32002, 'x')], 'both invalid params': [says(-32602, 'x'), says(-32602, 'x')], 'the token call alone': [onlyCalls(-32603), onlyCalls(-32603)],
    }
    const chainFor = (i) => ({ ...base, id: `made-up-${i}`, rpcs: [`https://a${i}.invalid`, `https://b${i}.invalid`] })
    const list = Object.entries(ways)
    globalThis.fetch = async (url, init) => {
      const [, side, i] = String(url).match(/^https:\/\/([ab])(\d+)\.invalid/)
      return list[Number(i)][1][side === 'a' ? 0 : 1](init)
    }
    const shown = await Promise.all(list.map(async ([way], i) => {
      const e = await evm.getEvmBalances(chainFor(i), OTHER_ADDR).then((b) => ({ read: b }), (x) => x)
      return [way, e instanceof Error ? evm.evmBalanceErrorText(e, chainFor(i)) : `read as ${e.read?.gas} and ${e.read?.token}`]
    }))
    globalThis.fetch = realFetch
    // two sentences, both the wallet's own: nobody answered, or what came back was no balance
    const reached = "Couldn't reach the Base network right now. Your coins are safe; try again in a moment."
    const read = "Couldn't read your balance on Base right now. Your coins are safe; try again in a moment."
    const raw = shown.filter(([, text]) => text !== reached && text !== read)
    check('D1f a balance no server gave says so on the card in the wallet\'s own plain words, however the two of them failed (15 ways): never the library\'s "An unknown RPC error occurred.", "Missing or invalid parameters." or "Cannot convert undefined to a BigInt"',
      shown.length === 15 && raw.length === 0 && Object.fromEntries(shown)['both down'] === reached && Object.fromEntries(shown)['both an internal error'] === read, raw.map((x) => x.join(': ')).join(' | '))
    // On the send form the same words of the library's can be about the payment
    // or the token: a contract that won't say what you hold, a server's test run
    // that the transfer failed. "Couldn't reach the network" was wrong there.
    const ofThePayment = [
      'The total cost (gas * gas fee + value) of executing this transaction exceeds the balance of the account.',
      'An error occurred while executing: Missing or invalid parameters.',
      'The fee cap (`maxFeePerGas` = 1 gwei) cannot be lower than the block base fee.',
      'The contract function "balanceOf" reverted.',
      'The contract function "balanceOf" returned no data ("0x").',
      'An internal error was received.',
      'Missing or invalid parameters.',
      'An unknown RPC error occurred.',
    ].map((m) => evm.evmErrorText({ shortMessage: m, message: m }, base)).filter((said) => /Couldn't (?:reach|read)/.test(said))
    check('D1g ...and only there: on the send form the library\'s words can be about the payment itself or a token\'s contract, and never read as the network being out of reach', ofThePayment.length === 0, ofThePayment.join(' | '))
  }

  // BL15: a reverted send is not a completed one
  const ME = '0x9858EfFD232B4033E47d90003D41EC34EcaEda94'
  const OTHER = '0x1111111111111111111111111111111111111111'
  const realFetch = globalThis.fetch
  globalThis.fetch = async (url) => {
    const u = String(url)
    if (u.includes('token-transfers')) return new Response(JSON.stringify({ items: [] }), { status: 200 })
    return new Response(JSON.stringify({ items: [
      { hash: '0x' + 'a1'.repeat(32), timestamp: '2026-10-01T00:00:00Z', from: { hash: ME }, to: { hash: OTHER }, value: '1000', status: 'error' },
      { hash: '0x' + 'a2'.repeat(32), timestamp: '2026-10-01T00:00:00Z', from: { hash: ME }, to: { hash: OTHER }, value: '2000', status: 'ok' },
      { hash: '0x' + 'a3'.repeat(32), timestamp: '2026-10-01T00:00:00Z', from: { hash: OTHER }, to: { hash: ME }, value: '3000', status: 'error' },
    ] }), { status: 200 })
  }
  const rows = await evm.fetchEvmHistory(base, ME)
  globalThis.fetch = realFetch
  const byHash = Object.fromEntries(rows.map((r) => [r.hash.slice(2, 4), r]))
  check('D2 a reverted send is marked failed, a confirmed one is not, and a reverted incoming payment never arrived (BL15)',
    byHash.a1?.failed === true && byHash.a2?.failed === undefined && byHash.a3 === undefined, rows.map((r) => `${r.hash.slice(2, 4)}:${r.failed ?? ''}`).join())

  // BL16: tiny amounts
  check('D3 a fee below the sixth place keeps two significant digits instead of reading 0.000000 (BL16)',
    evm.formatEvmAmount(412_345_678n, 18) === '0.00000000041' && evm.formatEvmAmount(1n, 18) === '0.000000000000000001' && evm.formatEvmAmount(1_234_567_000_000_000n, 18) === '0.001234' && evm.formatEvmAmount(0n, 18) === '0' && evm.formatEvmAmount(-412_345_678n, 18) === '-0.00000000041')

  // the dashboard's side (App, Dashboard, EvmCard), read from the source
  const { readFileSync } = await import('node:fs')
  const read = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8')
  const app = read('App.tsx')
  check('D4 an EVM history is read again for a few polls after its balance changed (the explorer can lag; BL17)',
    /if \(changed\) historyDueRef\.current\[chain\.id\] = 3/.test(app) && /prev\.txs\.length === 0 \|\| due > 0 \|\| unread\)/.test(app))
  check('D5 payment alerts: the gas coin too, through lib/alerts.ts, practice marked (BL18)',
    /alertGrowth\(chain, chain\.gas\.symbol, prev\.gas, b\.gas/.test(app) && /receivedAmount\(alertBookRef\.current, `\$\{chain\.id\}:\$\{asset\}`, shown, now, Date\.now\(\)\)/.test(app) && /chain\.mainnet \? '' : ' \(practice\)'/.test(app))
  {
    // the rules themselves (review 2026-10-28: a blanket quiet window per
    // chain swallowed a real payment that came in beside a swap, for good)
    const { newAlertBook, expectCredit, receivedAmount, OWN_CREDIT_MS } = await import('../src/lib/alerts.ts')
    const K = 'sol:USDC'
    let book = newAlertBook()
    const t0 = 1_000_000
    check('D5a a balance that grew alerts the growth, once (a second refresh with the same balance says nothing)',
      receivedAmount(book, K, 5_000_000n, 7_000_000n, t0) === 2_000_000n && receivedAmount(book, K, 5_000_000n, 7_000_000n, t0) === null)
    book = newAlertBook()
    expectCredit(book, K, 10_000_000n, t0)
    check('D5b the wallet\'s own swap credit (said before it went out) is silent, a little above its quote included',
      receivedAmount(book, K, 0n, 10_200_000n, t0 + 5_000) === null)
    book = newAlertBook()
    expectCredit(book, K, 10_000_000n, t0)
    check('D5c ...but a real payment that lands beside it still alerts, less only what the swap may have credited',
      receivedAmount(book, K, 0n, 110_000_000n, t0 + 5_000) === 110_000_000n - 10_500_000n)
    book = newAlertBook()
    expectCredit(book, K, 10_000_000n, t0)
    receivedAmount(book, K, 0n, 10_000_000n, t0 + 5_000)
    check('D5d ...and once the swap\'s credit is used up, a later payment in the window alerts (less the bit of headroom left)',
      receivedAmount(book, K, 0n, 30_000_000n, t0 + 20_000) === 20_000_000n - 500_000n)
    book = newAlertBook()
    expectCredit(book, K, 10_000_000n, t0)
    check('D5e a credit nobody saw arrive expires: a payment after the window alerts in full',
      receivedAmount(book, K, 0n, 10_000_000n, t0 + OWN_CREDIT_MS + 1) === 10_000_000n)
    book = newAlertBook()
    expectCredit(book, K, 10_000_000n, t0)
    const putBack = receivedAmount(book, K, 0n, 10_000_000n, t0 - 3_600_000)
    expectCredit(book, K, 1_000_000n, t0 - 3_600_000)
    check('D5e2 ...and with the device\'s clock put back an hour since it was said it is over too, and adds nothing to a new one: payments of that coin were silent until the clock had caught up (review 2026-12-24)',
      putBack === 10_000_000n && receivedAmount(book, K, 10_000_000n, 20_000_000n, t0 - 3_600_000 + 5_000) === 10_000_000n - 1_050_000n, String(putBack))
    check('D5f a swap, a SOL stake withdrawal and a TRON claim / withdrawal / unstake each say what they may credit BEFORE they broadcast',
      /onOwnCredit\(prepared\.direction === 'sol-to-usdc' \? chain\.usdc\.symbol : 'SOL', prepared\.outAmount\)\n    broadcastSwap\(/.test(read('components/SolSwapModal.tsx')) &&
        /if \(prepared\.kind === 'withdraw'\) onOwnCredit\('SOL', prepared\.amount\)\n    broadcastStakeAction\(/.test(read('components/SolStakeModal.tsx')) &&
        /onOwnCredit\('TRX', \(stake\.unclaimedReward \?\? 0n\) \+ ready\)\n    \}\n    settle\(broadcastTronSend/.test(read('components/TronStakeModal.tsx')) &&
        !/ownAction/.test(app + read('components/Dashboard.tsx')))
  }
  {
    // r2journeys-7 (audit 2026-12-16): the Settings row named "Payment alerts" turns the device's
    // notifications on and off, never the "Received" messages inside the wallet (it defaults to Off,
    // and those are the alert that always works); and its note called every refusal "blocked for this
    // site", told an iPhone's Safari tab, which has no notifications, to allow them in the browser's
    // settings, and a prompt merely dismissed "blocked". Settings is rendered here, on each kind of browser.
    const { createElement } = await import('react')
    const { renderToStaticMarkup } = await import('react-dom/server')
    const { default: SettingsModal } = await import('../src/components/SettingsModal.tsx')
    const noop = () => {}
    const hadNotification = 'Notification' in globalThis
    const before = globalThis.Notification
    // the Notifications section's words, as shown, for a browser with this Notification API (or none)
    const section = (api, notifyEnabled, notifyPermission) => {
      if (api === undefined) delete globalThis.Notification
      else globalThis.Notification = api
      const html = renderToStaticMarkup(createElement(SettingsModal, {
        mode: 'real', onRequestModeChange: noop, onLock: noop, onErase: noop, onClose: noop,
        bioAvailable: false, bioEnrolled: false, onEnableBiometric: async () => {}, onDisableBiometric: noop,
        notifyEnabled, notifyPermission, onToggleNotify: async () => {},
        onExportCsv: noop, csvNetworks: [], csvCovers: ['Bitcoin'], hwRecords: [], onAddHardware: noop, onRemoveHardware: noop,
        initialSection: null, shownNetworks: ['btc', 'base'], networksDecided: true, fundedNetworks: [], onSetNetworkShown: noop,
        contactKnown: () => ({ own: [], counterparties: [] }),
      }))
      const at = html.indexOf('>Notifications</h3>')
      return at < 0 ? 'no Notifications section' : html.slice(at + 1, html.indexOf('</section>', at)).replace(/<[^>]*>/g, ' ').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim()
    }
    const blocked = 'System notifications are blocked for this site'
    const seen = {
      off: section({ permission: 'default' }, false, 'default'),
      safariTab: section(undefined, true, 'denied'), // no Notification API: notify.ts reads it as 'denied'
      dismissed: section({ permission: 'default' }, true, 'default'),
      refused: section({ permission: 'denied' }, true, 'denied'),
      allowed: section({ permission: 'granted' }, true, 'granted'),
    }
    if (hadNotification) globalThis.Notification = before
    else delete globalThis.Notification
    check('D5g Settings names the row for what it turns on and off, "System notifications", and says the "Received" messages inside the wallet show either way',
      /^Notifications System notifications Off “Received” messages show inside the wallet whether this is on or off; this adds a notification from your device, with no amount\. Both come only while the wallet is open/.test(seen.off) &&
        !/Payment alerts/.test(Object.values(seen).join()), seen.off)
    check('D5h ...and its note while they are on but not shown goes by cause: a browser with no notifications (an iPhone\'s Safari tab) is told to add the wallet to the Home Screen; a prompt only dismissed, that it can be asked again; only a refusal is "blocked"; allowed, no note',
      /This browser can’t show notifications here\. On iPhone or iPad, add the wallet to your Home Screen first\./.test(seen.safariTab) && !seen.safariTab.includes(blocked) &&
        /Not allowed yet\. Turn this off and on again to be asked, or allow notifications for this site in your browser’s settings\./.test(seen.dismissed) && !seen.dismissed.includes(blocked) &&
        seen.refused.includes(`${blocked}, so alerts will only appear inside the app. Allow notifications in your browser settings to get them on your lock screen.`) &&
        !/Home Screen|Not allowed yet|blocked/.test(seen.allowed + seen.off),
      JSON.stringify(seen))
  }
  const card = read('components/EvmCard.tsx')
  check('D6 the BNB card names BNB, rows have unique keys, and a refresh the user asked for shows its error even when a poll superseded it (BL23)',
    /chain\.gasPrimary === true \? chain\.gas\.symbol : chain\.token\.symbol/.test(card) && /\$\{t\.direction\}-\$\{i\}/.test(card) && (app.match(/const manualFailed = manualWaitingRef\.current\[chain\.id\] === true/g) ?? []).length === 3)
  check('D7 the EVM send form shows errors through evmErrorText (BL13)', (read('components/EvmSendModal.tsx').match(/evmErrorText\(e, chain\)/g) ?? []).length === 2)
  const evmRefresh = app.slice(app.indexOf('const refreshEvm = useCallback('), app.indexOf('const refreshSol = useCallback('))
  // every rule for an element of that class, one under a longer selector or in a media query included
  const boxRules = [...read('styles.css').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter((m) => m[1].split(',').some((one) => one.trim().split(/[\s>+~]+/).at(-1).split(/(?=[.:#[])/).includes('.chain-error'))).map((m) => m[2]).join('')
  const breaking = [...boxRules.matchAll(/(overflow-wrap|word-break|word-wrap|white-space):\s*([^;]+);/g)].map((m) => `${m[1]} ${m[2]}`).join()
  check('D7b ...and the EVM cards show a failed refresh in the wallet\'s own words (evmBalanceErrorText), and the box an error stands in breaks a word too long for the screen',
    /error: opts\?\.silent === true && !manualFailed \? s\[chain\.id\]\.error : lib\.evmBalanceErrorText\(e, chain\),/.test(evmRefresh) && !/errMessage\(/.test(evmRefresh) && breaking === 'overflow-wrap anywhere', breaking)
}

console.log('--- E. UTXO fee rates from any service are clamped (review 2026-10-29) ---')
{
  const { toRate, EsploraProvider } = await import('../src/lib/esplora.ts')
  const { CHAINS } = await import('../src/lib/networks.ts')
  check('E1 toRate rounds up, floors at 1 and caps at 1,000 sat/vB; nonsense reads as 1',
    toRate(4.2) === 5n && toRate(0.2) === 1n && toRate(0) === 1n && toRate(-7) === 1n && toRate(1_000_000) === 1000n &&
      toRate(NaN) === 1n && toRate(Infinity) === 1n && toRate(999.01) === 1000n)
  const realFetch = globalThis.fetch
  const answer = {}
  globalThis.fetch = async (url) => {
    const u = String(url)
    if (u.endsWith('/v1/fees/recommended')) return answer.recommended ? new Response(JSON.stringify(answer.recommended)) : new Response('not found', { status: 404 })
    if (u.endsWith('/fee-estimates')) return new Response(JSON.stringify(answer.estimates))
    return new Response('not found', { status: 404 })
  }
  answer.recommended = { fastestFee: 1e9, halfHourFee: 5_000, hourFee: -3 }
  const mp = await new EsploraProvider(CHAINS.btc.providers[0], CHAINS.btc).getFeeOptions()
  check('E2 a mempool-style service asking a billion sat/vB is held to 1,000; a negative rate reads as 1',
    mp.map((f) => f.rate).join() === '1000,1000,1', mp.map((f) => f.rate).join())
  answer.recommended = null
  answer.estimates = { 1: 4_000_000, 3: 12.5, 6: 'x' }
  const bs = await new EsploraProvider(CHAINS.btc.providers.find((p) => p.name === 'blockstream.info'), CHAINS.btc).getFeeOptions()
  check('E3 an esplora /fee-estimates answer is clamped the same way',
    bs.map((f) => f.rate).join() === '1000,13,1', bs.map((f) => f.rate).join())
  globalThis.fetch = realFetch
  const { readFileSync } = await import('node:fs')
  const src = (f) => readFileSync(new URL(`../src/lib/${f}`, import.meta.url), 'utf8')
  check('E4 BlockCypher and Bitcore fee answers go through the same toRate',
    /return toRate\(perKb \/ 1000\)/.test(src('blockcypher.ts')) && /return toRate\(Math\.round\(r\.feerate \* 1e8\) \/ 1000\)/.test(src('bitcore.ts')))
}

// ===========================================================================
// F. Solana stake slots someone sent SOL to — a fake RPC (audit 2026-12-16, engines-2)
console.log('--- F. Solana stake slots someone sent SOL to (audit 2026-12-16) ---')
{
  const sol = await import('../src/lib/sol.ts')
  const solstake = await import('../src/lib/solstake.ts')
  const CH = sol.SOL_CHAINS.sol
  const key = sol.deriveSolKey(MN)
  const SYSTEM = '11111111111111111111111111111111'
  const VOTE = 'Vote111111111111111111111111111111111111111'
  const slotAddr = Array.from({ length: solstake.MAX_STAKE_ACCOUNTS }, (_, i) => solstake.stakeAccountAddress(key.address, i))
  // what each slot holds: null (no account), 'dust' (SOL a stranger sent: system-owned, no data) or 'stake'
  let slots = []
  let answer = 'whole' // or 'short' (three entries) or 'none' (no list)
  const dust = () => ({ owner: SYSTEM, lamports: 890_880, executable: false, rentEpoch: 0, space: 0, data: ['', 'base64'] })
  const stake = (parsed) => ({ owner: solstake.STAKE_PROGRAM, lamports: 3_282_880, executable: false, rentEpoch: 0, space: 200,
    data: parsed
      ? { program: 'stake', space: 200, parsed: { type: 'delegated', info: { stake: { delegation: { voter: VOTE, activationEpoch: '400', deactivationEpoch: '18446744073709551615' } } } } }
      : ['AgAAAA==', 'base64'] })
  const realFetch = globalThis.fetch
  globalThis.fetch = async (_url, init) => {
    const { id, method, params } = JSON.parse(init.body)
    const ok = (result) => json({ jsonrpc: '2.0', id, result })
    switch (method) {
      case 'getMultipleAccounts': {
        const parsed = params[1]?.encoding === 'jsonParsed'
        const value = params[0].map((a) => {
          const s = slots[slotAddr.indexOf(a)] ?? null
          return s === 'dust' ? dust() : s === 'stake' ? stake(parsed) : null
        })
        return ok(answer === 'none' ? { context: { slot: 1 } } : { context: { slot: 1 }, value: answer === 'short' ? value.slice(0, 3) : value })
      }
      case 'getEpochInfo': return ok({ epoch: 500, blockHeight: 1_000, absoluteSlot: 22_001_000 })
      case 'getStakeMinimumDelegation': return ok({ context: { slot: 1 }, value: 1_000_000_000 })
      case 'getBalance': return ok({ context: { slot: 1 }, value: 10_000_000_000 })
      case 'getMinimumBalanceForRentExemption': return ok(params[0] === 200 ? 2_282_880 : 890_880)
      case 'getLatestBlockhash': return ok({ context: { slot: 1 }, value: { blockhash: '11111111111111111111111111111111', lastValidBlockHeight: 1_150 } })
      default: return json({ jsonrpc: '2.0', id, error: { code: -32601, message: `mock: no ${method}` } })
    }
  }
  const stakeNow = () => solstake.prepareCreateStake(CH, key, 1_000_000_000n, VOTE).catch((e) => e)
  const blamesStakes = (m) => /in use|Withdraw a finished stake/i.test(m)

  slots = Array(8).fill('dust')
  const listed = await solstake.fetchStakeAccounts(CH, key.address)
  const f1 = (await stakeNow())?.message ?? ''
  check('F1 SOL someone sent to all eight stake addresses: the list shows nothing staked, and Stake SOL is refused in words that name that cause, say the coins are safe and what still works, never "in use" or "Withdraw a finished stake" (audit 2026-12-16, engines-2)',
    listed.length === 0 && /^Someone has sent SOL to all 8 addresses this wallet opens stakes at, and coins sitting there block a new stake\./.test(f1) &&
      /Your coins are safe: nothing sent there can take from your balance/.test(f1) && /you can still send and receive SOL as usual\.$/.test(f1) && !blamesStakes(f1),
    `${listed.length} listed; ${f1.slice(0, 90)}`)

  slots = ['stake', 'dust', 'stake', 'dust', 'dust', 'stake', 'dust', 'dust']
  const listed2 = await solstake.fetchStakeAccounts(CH, key.address)
  const f2 = (await stakeNow())?.message ?? ''
  check('F2 three stakes beside five such addresses: the refusal counts both as the list shows them, and offers withdrawing a finished stake',
    listed2.length === 3 && /^Of the 8 addresses this wallet opens stakes at, 3 hold your stakes, and SOL someone has sent to the other 5 blocks new stakes there\. Your coins and stakes are safe/.test(f2) &&
      /Withdraw a finished stake to free its address for a new one\.$/.test(f2),
    f2.slice(0, 90))
  slots = ['dust', 'dust', 'dust', 'stake', 'dust', 'dust', 'dust', 'dust']
  const one = (await stakeNow())?.message ?? ''
  slots = ['stake', 'stake', 'stake', 'stake', 'dust', 'stake', 'stake', 'stake']
  const seven = (await stakeNow())?.message ?? ''
  check('F2b ...one stake and seven blocked, seven stakes and one blocked',
    /, 1 holds your stake, and SOL someone has sent to the other 7 blocks new stakes there\./.test(one) &&
      /, 7 hold your stakes, and SOL someone has sent to the other one blocks a new stake there\./.test(seven),
    `${one.slice(40, 120)} / ${seven.slice(40, 120)}`)

  slots = Array(8).fill('stake')
  const f3 = (await stakeNow())?.message ?? ''
  check('F3 eight stakes of the wallet\'s own still read as before (control)', f3 === 'All 8 stake slots are in use. Withdraw a finished stake to free one.', f3)
  slots = [...Array(7).fill('dust'), null]
  const f4 = await stakeNow()
  check('F4 seven blocked and one free: the stake opens at the free one, kailah:stake:7 (control)',
    f4?.kind === 'create' && f4.stakeAccount === slotAddr[7] && f4.amount === 1_000_000_000n, f4?.message ?? f4?.stakeAccount)

  slots = Array(8).fill('dust')
  const list = () => solstake.fetchStakeAccounts(CH, key.address).then((l) => `${l.length} listed`, (e) => e.message)
  answer = 'short'
  const short = (await stakeNow())?.message ?? ''
  const shortList = await list()
  answer = 'none'
  const none = (await stakeNow())?.message ?? ''
  const noList = await list()
  answer = 'whole'
  check('F5 an answer with fewer than eight entries, or none, is a failed read, never "in use"',
    [short, none].every((m) => /^Couldn't read your stake accounts from the Solana network\. Your coins are safe/.test(m) && !blamesStakes(m)),
    `${short.slice(0, 60)} / ${none.slice(0, 60)}`)
  check('F5b ...nor "nothing staked": the list of stakes fails on it too, so the card, the Stake screen and the total say it wasn\'t read (it came back empty, and passed for a wallet with no stake)',
    [shortList, noList].every((m) => /^Couldn't read your stake accounts from the Solana network\./.test(m)), `${shortList.slice(0, 60)} / ${noList.slice(0, 60)}`)

  // Second look, 2026-12-23: a server answers a read that names no commitment
  // with the finalized state, a dozen seconds behind the confirmed one. The
  // USDC's named none and the SOL's did, so for a check after a swap the card
  // held both sides of it: 109 SOL and the 990 USDC they had been bought with.
  {
    const ofStakes = globalThis.fetch
    const usdcAccount = (units) => {
      const data = new Uint8Array(165)
      new DataView(data.buffer).setBigUint64(64, units, true)
      return { owner: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', lamports: 2_039_280, executable: false, rentEpoch: 0, space: 165, data: [Buffer.from(data).toString('base64'), 'base64'] }
    }
    const own = sol.solUsdcAta(CH, key.address)
    globalThis.fetch = async (url, init) => {
      const { id, method, params } = JSON.parse(init.body)
      const swapped = params?.at(-1)?.commitment === 'confirmed'
      const ok = (value) => json({ jsonrpc: '2.0', id, result: { context: { slot: 1 }, value } })
      if (method === 'getBalance') return ok(swapped ? 109_000_000_000 : 10_000_000_000)
      if (method === 'getAccountInfo') return ok(params[0] === own ? usdcAccount(swapped ? 0n : 990_000_000n) : null)
      return ofStakes(url, init)
    }
    const [coin, token] = [await sol.getSolBalance(CH, key.address), await sol.getSolUsdcBalance(CH, key.address)]
    const { base58 } = await import('@scure/base')
    const payee = base58.encode(new Uint8Array(32).fill(7)) // made up
    const max = await sol.prepareSolSend({ chain: CH, key, asset: 'usdc', to: payee, amount: 0n, sendMax: true }).then((p) => `${p.amount} prepared`, (e) => e.message)
    globalThis.fetch = ofStakes
    check('F8 the USDC is read as of the same moment as the SOL beside it, so no total counts both sides of a swap just made; and a MAX send of USDC just spent is refused here, not made and refused by the network',
      coin === 109_000_000_000n && token === 0n && max === 'Enter a USDC amount to send.', `${coin} lamports beside ${token} USDC units; MAX: ${max}`)
  }

  // Audit 2026-12-16 (r2money2-4): the list reads only the eight addresses this wallet
  // opens stakes at, so a Phantom or Solflare user's stakes for the same phrase were
  // left out of the list, the card and the total, under "Nothing staked yet." The stake
  // screen (both an empty and a filled list) and the card now say whose stakes they are.
  {
    const { createElement } = await import('react')
    const { renderToStaticMarkup } = await import('react-dom/server')
    const { default: SolStakeModal } = await import('../src/components/SolStakeModal.tsx')
    const { default: SolCard } = await import('../src/components/SolCard.tsx')
    const noop = () => {}
    const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;|&rsquo;/g, '’').replace(/\s+/g, ' ')
    const solState = (stakeAccounts) => ({ balance: 5_000_000_000n, usdcBalance: null, stakeAccounts, txs: [], loading: false, error: null })
    const ownStake = { index: 0, address: slotAddr[0], lamports: 3_282_880n, state: 'active', validator: VOTE }
    const list = (stakeAccounts) =>
      renderToStaticMarkup(createElement(SolStakeModal, { chain: CH, solKey: key, state: solState(stakeAccounts), price: undefined, onClose: noop, onChanged: noop, onOwnCredit: noop }))
    const empty = list([])
    const filled = list([ownStake])
    const NOTE = 'Only stakes made in Kailah are listed. Stakes made with this recovery phrase in another wallet aren’t listed here or counted in your total balance. They’re safe, and the wallet that made them still shows them. Your account on the explorer'
    const link = `href="${CH.explorerAddr(key.address)}"`
    check('F6 the stake screen says it lists only the stakes made in Kailah, that another wallet\'s stakes for the same phrase are safe and still shown there, and links the account on the explorer: with nothing staked ("Nothing staked in Kailah yet.") and with a stake listed (r2money2-4)',
      text(empty).includes(NOTE) && text(empty).includes('Nothing staked in Kailah yet.') && !text(empty).includes('Nothing staked yet.') && empty.includes(link) &&
        text(filled).includes(NOTE) && filled.includes(link) && text(filled).includes('0.003282 SOL'),
      text(empty).slice(0, 400))
    const card = text(renderToStaticMarkup(createElement(SolCard, {
      chain: CH, address: key.address, state: solState([ownStake]), price: undefined, usdcPrice: undefined, history: undefined,
      onRefresh: noop, onReceive: noop, onSend: noop, onBuy: noop, onSwap: noop, onStake: noop, onTxClick: noop,
    })))
    // Review 2026-12-23: with the lookup failed, the screen said "Nothing staked in Kailah
    // yet." to someone who had staked. Never read (null) is its own state now.
    const unreadList = (o) =>
      text(renderToStaticMarkup(createElement(SolStakeModal, { chain: CH, solKey: key, state: { ...solState(null), ...o }, price: undefined, onClose: noop, onChanged: noop, onOwnCredit: noop })))
    const failedList = unreadList({ lookupFailed: true })
    const comingList = [unreadList({ historyPending: true, stakesPending: true }), unreadList({ loading: true })]
    const activityOut = unreadList({ historyPending: true, stakesPending: false, lookupFailed: true })
    check('F6c a stake the wallet couldn\'t read is said to be unread, never "Nothing staked": while its first lookup is under way the screen says it is checking, and after one that failed, the activity still being read or not, that it will try again',
      [failedList, activityOut].every((t) => t.includes('Stakes made in Kailah couldn’t be read just now. The wallet will try again.')) && comingList.every((t) => t.includes('Checking for stakes made in Kailah…')) &&
        [failedList, activityOut, ...comingList].every((t) => !t.includes('Nothing staked') && t.includes(NOTE)),
      `${failedList.slice(300, 700)} | ${comingList[0].slice(300, 600)}`)
    const outage = { error: 'Couldn\u2019t reach the Solana network.' }
    const [oldEmpty, oldFilled] = [unreadList({ stakeAccounts: [], ...outage }), unreadList({ stakeAccounts: [ownStake], ...outage })]
    check('F6d ...nor after a refresh that failed altogether, which only the card behind the screen said: a list from before it is marked, and an empty one is never "Nothing staked"',
      oldEmpty.includes('Stakes made in Kailah couldn’t be read just now. The wallet will try again.') && !oldEmpty.includes('Nothing staked') &&
        oldFilled.includes('0.003282 SOL') && oldFilled.includes('This list couldn’t be read again just now, so it may be out of date. The wallet will try again.'),
      `${oldEmpty.slice(300, 700)} | ${oldFilled.slice(300, 700)}`)
    check('F6b ...and the card\'s stake row counts them as "SOL staked in Kailah"', /0\.003282 SOL staked in Kailah Manage/.test(card), card.slice(0, 300))

    // Audit 2026-12-16 (r2money2-5): the form picks the same validator first every time, so
    // two stakes with one validator are likely, and an Unstake's review showed only that
    // validator and the fee: nothing said which of the two stake accounts the signature
    // stops. It now names the account and its balance, as the list shows them.
    const { SolStakeReviewRows } = await import('../src/components/SolStakeModal.tsx')
    const { shortAddress } = await import('../src/lib/format.ts')
    const review = (prepared) => text(renderToStaticMarkup(createElement(SolStakeReviewRows, { prepared })))
    const second = { index: 2, address: slotAddr[2], lamports: 52_282_880n, state: 'activating', validator: VOTE }
    const one = await solstake.prepareDeactivate(CH, key, ownStake).catch((e) => e)
    const two = await solstake.prepareDeactivate(CH, key, second).catch((e) => e)
    const r1 = one instanceof Error ? one.message : review(one)
    const r2 = two instanceof Error ? two.message : review(two)
    const { readFileSync } = await import('node:fs')
    const modalSrc = readFileSync(new URL('../src/components/SolStakeModal.tsx', import.meta.url), 'utf8')
    check('F7 an Unstake\'s review names the stake account, its status and its balance as the list shows them ("Balance", the deposit included, never "Amount staked"), so two stakes with the same validator read apart (r2money2-5; review of round 2)',
      r1.includes(`Stake account ${shortAddress(slotAddr[0])}`) && r1.includes('Status Earning rewards') && r1.includes('Balance 0.003282 SOL') && r1.includes(`Validator ${VOTE}`) &&
        r2.includes(`Stake account ${shortAddress(slotAddr[2])}`) && r2.includes('Status Starting up — earns from the next epoch') && r2.includes('Balance 0.052282 SOL') &&
        !r1.includes('Amount staked') && !r2.includes('Amount staked') && r1 !== r2 &&
        one.stakeAccount === slotAddr[0] && one.amount === ownStake.lamports && /<SolStakeReviewRows prepared=\{step\.prepared\} \/>/.test(modalSrc),
      `${r1.slice(0, 160)} | ${r2.slice(0, 160)}`)
    slots = [null, ...Array(7).fill('dust')]
    const create = await stakeNow()
    const rc = create instanceof Error ? create.message : review(create)
    check('F7b ...while a Stake\'s review still shows "Amount" to the last unit and no stake account row (control)',
      /Action Stake Amount 1 SOL Validator/.test(rc) && !rc.includes('Stake account') && !rc.includes('Amount staked') && !rc.includes('Status') && !rc.includes('Balance'), rc.slice(0, 200))
  }

  globalThis.fetch = realFetch
  key.zero()
}

// ===========================================================================
// G. Sparklines: every symbol a card draws a 7-day sparkline for has a
// history source — a mock CoinGecko and Coinbase Exchange (audit 2026-12-16, engines-7)
console.log('--- G. every card\'s sparkline has a price-history source (audit 2026-12-16) ---')
{
  const { readFileSync } = await import('node:fs')
  const read = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8')
  const dash = read('components/Dashboard.tsx')
  const app = read('App.tsx')
  const { CHAINS } = await import('../src/lib/networks.ts')
  const { SOL_CHAINS } = await import('../src/lib/sol.ts')
  const prices = await import('../src/lib/prices.ts')

  // The history each card is handed, as Dashboard writes it. G1 fails when a
  // card's line changes or a card is added: bring this table and `symbols` along.
  const HANDED = {
    ChainCard: 'priceHistory={historyFor(s.chain)}',
    'evmUi.EvmCard': 'history={priceHistory[chain.gasPrimary === true ? chain.gas.priceSymbol : chain.token.priceSymbol]}',
    'solUi.SolCard': 'history={priceHistory[chain.priceSymbol]}',
    'tronUi.TronCard': null,
  }
  const cards = [...dash.matchAll(/<(ChainCard|\w+\.\w+Card)\b([\s\S]*?)\/>/g)]
    .map(([, name, props]) => [name, props.match(/\b(?:priceHistory|history)=\{[^\n]*\}/)?.[0] ?? null])
  check('G1 the cards are handed the history this check reads: a UTXO card its coin\'s, an EVM card its token\'s (its gas coin\'s on a gas-first network), the Solana card SOL\'s, the TRON card none',
    cards.length === Object.keys(HANDED).length && cards.every(([name, prop]) => name in HANDED && HANDED[name] === prop) &&
      /const historyFor = \(chain: ChainConfig\): PricePoint\[\] =>\n\s*chain\.priceSymbol !== undefined \? \(priceHistory\[chain\.priceSymbol\] \?\? \[\]\) : \[\]/.test(dash),
    cards.map(([n, p]) => `${n}: ${p}`).join(' | '))
  const symbols = [...new Set([
    ...Object.values(CHAINS).flatMap((c) => (c.priceSymbol !== undefined ? [c.priceSymbol] : [])),
    ...Object.values(evm.EVM_CHAINS).map((c) => (c.gasPrimary === true ? c.gas.priceSymbol : c.token.priceSymbol)),
    ...Object.values(SOL_CHAINS).map((c) => c.priceSymbol),
  ])].sort()

  // App asks a history for each symbol of its price list, once per unlock
  const list = app.match(/\nconst PRICE_SYMBOLS = \[\n([\s\S]*?)\n\]\n/)?.[1] ?? ''
  const fromChains = /^\s*\.\.\.Object\.values\(CHAINS\)\.flatMap\(\(c\) => \(c\.priceSymbol !== undefined \? \[c\.priceSymbol\] : \[\]\)\),$/m.test(list)
  const listed = new Set([
    ...(fromChains ? Object.values(CHAINS).flatMap((c) => (c.priceSymbol !== undefined ? [c.priceSymbol] : [])) : []),
    ...[...list.matchAll(/^\s*'(\w+)',?$/gm)].map((m) => m[1]),
  ])
  check('G2 ...and App asks a 7-day history for every one of them',
    symbols.every((s) => listed.has(s)) && /for \(const symbol of PRICE_SYMBOLS\) \{\n\s*fetchPriceHistory\(symbol\)/.test(app),
    `cards: ${symbols.join(' ')}; asked: ${[...listed].join(' ')}`)

  const urls = []
  let geckoDown = false
  const now = Math.floor(Date.now() / 1000)
  const realFetch = globalThis.fetch
  globalThis.fetch = async (url) => {
    const u = String(url)
    urls.push(u)
    if (u.startsWith('https://api.coingecko.com/api/v3/coins/')) {
      if (geckoDown) return new Response('{"status":{"error_code":429}}', { status: 429 })
      return json({ prices: Array.from({ length: 169 }, (_, i) => [(now - (168 - i) * 3600) * 1000, 100 + i]) })
    }
    if (u.startsWith('https://api.exchange.coinbase.com/products/')) {
      return json(Array.from({ length: 28 }, (_, i) => [now - i * 21_600, 99, 101, 100, 100 + i, 5]))
    }
    return new Response('not found', { status: 404 })
  }
  const gecko = (id) => `https://api.coingecko.com/api/v3/coins/${id}/market_chart?vs_currency=usd&days=7`
  geckoDown = true
  const solBackup = await prices.fetchPriceHistory('SOL')
  geckoDown = false
  check('G3 SOL\'s history is asked of CoinGecko by the id the Solana config names ("solana"), and comes from Coinbase\'s SOL-USD candles when CoinGecko fails',
    urls[0] === gecko(SOL_CHAINS.sol.coingeckoId) && urls[1]?.startsWith('https://api.exchange.coinbase.com/products/SOL-USD/candles') === true && solBackup.length > 1,
    `${urls.join(' ')} → ${solBackup.length} points`)
  // Coinbase Exchange quotes USDC in no USD product: USDC-USD answered 404 in
  // every release walk (2.9.0 and 2.9.1), and its product list of 2026-12-22
  // has USDC against seven other currencies only.
  geckoDown = true
  const beforeUsdc = urls.length
  const usdcBackup = await prices.fetchPriceHistory('USDC')
  const usdcAsked = urls.slice(beforeUsdc)
  geckoDown = false
  check('G3b USDC\'s history has no Coinbase fallback (Coinbase Exchange has no USDC-USD product): with CoinGecko failing it asks nothing more and draws no line, cached nowhere, so G4\'s next call asks CoinGecko again',
    usdcAsked.length === 1 && usdcAsked[0] === gecko('usd-coin') && usdcBackup.length === 0 && !urls.some((u) => u.includes('USDC-USD')),
    usdcAsked.join(' '))
  const priceSrc = readFileSync(new URL('../src/lib/prices.ts', import.meta.url), 'utf8')
  check('G3c the coins with that second source are Bitcoin, Dogecoin, Litecoin, ETH and SOL (Coinbase Exchange quotes BNB in dollars too, which isn\'t used)',
    /const COINBASE_PRODUCT: Record<string, string> = \{\n  BTC: 'BTC-USD',\n  DOGE: 'DOGE-USD',\n  LTC: 'LTC-USD',\n  ETH: 'ETH-USD',\n  SOL: 'SOL-USD',\n\}\n/.test(priceSrc))
  const points = {}
  for (const s of symbols) points[s] = (await prices.fetchPriceHistory(s)).length
  check('G4 every symbol a card draws a sparkline for gets a 7-day history, BNB (from CoinGecko\'s "binancecoin") and SOL included: both had no source, so their cards drew none (audit 2026-12-16, engines-7)',
    symbols.includes('SOL') && symbols.includes('BNB') && symbols.every((s) => points[s] > 1) && urls.includes(gecko('binancecoin')),
    Object.entries(points).map(([s, n]) => `${s} ${n}`).join(', '))
  globalThis.fetch = realFetch
}

console.log('--- S. a scanned code never moves a typed amount to another coin (audit 2026-12-16) ---')
{
  // The Solana form switched to SOL on any scan without a token, keeping the amount typed for USDC (and
  // MAX): "100" USDC became 100 SOL. The 0x form switched to the token on a request without an amount,
  // keeping an ETH amount. Read from the forms' scan handlers, as T6 reads the send screens.
  const { readFileSync } = await import('node:fs')
  const sol = readFileSync(new URL('../src/components/SolSendModal.tsx', import.meta.url), 'utf8')
  const evm = readFileSync(new URL('../src/components/EvmSendModal.tsx', import.meta.url), 'utf8')
  const solScan = /const handleScanDecoded = \(text: string\): string \| null => \{([\s\S]*?)\n {2}\}\n/.exec(sol)?.[1] ?? ''
  const evmScan = /const handleScanDecoded = \(text: string\): string \| null => \{([\s\S]*?)\n {2}\}\n/.exec(evm)?.[1] ?? ''
  const bareFirst = solScan.search(/if \(!\/\^solana:\/i\.test\(text\.trim\(\)\)\) \{\s*setScanOpen\(false\)\s*return null\s*\}/)
  check('S1 Solana: a bare address fills in the address and leaves the coin, the amount and MAX as chosen; only a payment request (solana:) names the coin',
    bareFirst > 0 && bareFirst < solScan.indexOf('setAsset(') && (solScan.match(/setAsset\(/g) ?? []).length === 1)
  check('S2 Solana: a request for the other coin that names no amount clears the amount typed and MAX, as the coin buttons do; one that names an amount fills it exactly',
    /if \(wanted !== asset && units === undefined\) \{\s*setSendMax\(false\)\s*setAmountStr\(''\)\s*\}\s*setAsset\(wanted\)/.test(solScan) &&
      /if \(units !== undefined\) \{\s*setSendMax\(false\)\s*setAmountStr\(formatTypedAmount\(units, wanted === 'usdc' \? chain\.usdc\.decimals : 9\)\)/.test(solScan))
  check('S3 0x networks: a request for the token that names no amount clears an amount typed in the network\'s own coin, and MAX, before switching',
    /if \(customToken === undefined && asset !== 'token' && !\(r\.amount !== undefined && r\.amount > 0n\)\) \{\s*setSendMax\(false\)\s*setAmountStr\(''\)\s*\}\s*if \(customToken === undefined\) setAsset\('token'\)/.test(evmScan))
}

console.log(failures === 0 ? '\nAll amount checks passed.' : `\n${failures} CHECK(S) FAILED.`)
process.exit(failures === 0 ? 0 : 1)
