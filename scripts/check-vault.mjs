// check-vault.mjs — OFFLINE. Vault v2 checks: Argon2id round trip, transparent v1 (PBKDF2) -> v2 upgrade,
// wrong password, tampered parameters, and the password-strength policy; and
// that Erase, as Shell.tsx runs it, leaves no kailah.* key the code names. And
// that the idle auto-lock and the recovery phrase's 60 seconds end on time
// when the device's clock is put back (2.9.3).
const store = new Map()
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => void store.set(k, String(v)),
  removeItem: (k) => void store.delete(k),
}
const { webcrypto } = await import('node:crypto')
if (!globalThis.crypto) globalThis.crypto = webcrypto
const { base64 } = await import('@scure/base')
const { saveVault, createVault, unlockVault, vaultKdf } = await import('../src/lib/vault.ts')
const { passwordProblem, passwordStrength } = await import('../src/components/PasswordForm.tsx')

const M = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'
let failures = 0
const check = (name, cond, detail = '') => { if (!cond) failures++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`) }
const rec = () => JSON.parse(localStorage.getItem('kailah.vault.v1'))

// --- v2 round trip ----------------------------------------------------------
let t0 = Date.now(); await saveVault(M, 'correct horse battery staple'); const saveMs = Date.now() - t0
check('saveVault writes a v2 argon2id record', rec().v === 2 && rec().kdf === 'argon2id' && rec().m === 32768 && rec().t === 3, `${saveMs} ms`)
t0 = Date.now(); check('unlockVault v2 returns the mnemonic', (await unlockVault('correct horse battery staple')) === M, `${Date.now() - t0} ms`)
check('vaultKdf reports argon2id', vaultKdf() === 'argon2id')
{ let msg = ''; try { await unlockVault('wrong password here') } catch (e) { msg = e.message }; check('v2 wrong password -> Wrong password', msg === 'Wrong password', msg) }
{ const r = rec(); r.m = 99999999; localStorage.setItem('kailah.vault.v1', JSON.stringify(r)); let msg = ''; const s = Date.now(); try { await unlockVault('correct horse battery staple') } catch (e) { msg = e.message }
  check('v2 absurd memory parameter refused immediately as damaged', /damaged/.test(msg) && Date.now() - s < 1000, `${msg} (${Date.now() - s}ms)`) }

// --- v1 legacy record built exactly as the old code did -> upgrade on unlock --
async function writeV1(mnemonic, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12))
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey'])
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt'])
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(mnemonic))
  localStorage.setItem('kailah.vault.v1', JSON.stringify({ v: 1, kdf: 'pbkdf2-sha256', iter: 600000, salt: base64.encode(salt), iv: base64.encode(iv), ct: base64.encode(new Uint8Array(ct)) }))
}
await writeV1(M, 'legacy pass 123')
check('legacy record is v1', rec().v === 1 && vaultKdf() === 'pbkdf2')
check('v1 unlock returns the mnemonic', (await unlockVault('legacy pass 123')) === M)
check('…and the record is now v2 argon2id', rec().v === 2 && rec().kdf === 'argon2id')
check('v2 unlock with the same password still works after upgrade', (await unlockVault('legacy pass 123')) === M)
await writeV1(M, 'legacy pass 123')
{
  // erase while the upgrade's slow derivation runs: the erased vault must not come back (review 2026-10-28)
  const pending = unlockVault('legacy pass 123')
  await new Promise((r) => setTimeout(r, 0))
  localStorage.removeItem('kailah.vault.v1')
  const got = await pending
  check('v1 unlock erased mid-upgrade: the upgrade writes nothing back (the erase holds)', got === M && localStorage.getItem('kailah.vault.v1') === null)
}
await writeV1(M, 'legacy pass 123')
{ let msg = ''; try { await unlockVault('nope nope nope') } catch (e) { msg = e.message }; check('v1 wrong password -> Wrong password, no upgrade', msg === 'Wrong password' && rec().v === 1, msg) }
{ const r = rec(); r.iter = 2000000000; localStorage.setItem('kailah.vault.v1', JSON.stringify(r)); let msg = ''; try { await unlockVault('legacy pass 123') } catch (e) { msg = e.message }; check('v1 absurd iter still refused as damaged', /damaged/.test(msg), msg) }

// --- a damaged record is not a wrong password (bug audit 2026-10-27, BL38) --
{
  await saveVault(M, 'correct horse battery staple')
  const good = localStorage.getItem('kailah.vault.v1')
  const tryWith = async (raw) => {
    localStorage.setItem('kailah.vault.v1', raw)
    try { await unlockVault('correct horse battery staple'); return 'unlocked' } catch (e) { return e.message }
  }
  const r = JSON.parse(good)
  const cases = {
    'not JSON': '{"v":2,"kdf":',
    'bad base64': JSON.stringify({ ...r, iv: '***not base64***' }),
    'an unknown version': JSON.stringify({ ...r, v: 7 }),
    'a short IV': JSON.stringify({ ...r, iv: base64.encode(new Uint8Array(4)) }),
    'a ciphertext shorter than its tag': JSON.stringify({ ...r, ct: base64.encode(new Uint8Array(8)) }),
  }
  const answers = {}
  for (const [what, raw] of Object.entries(cases)) answers[what] = await tryWith(raw)
  check('a record that can\'t be read says it is damaged, not "Wrong password": ' + Object.keys(cases).join(', '),
    Object.values(answers).every((m) => /damaged/.test(m)), JSON.stringify(answers))
  check('...while a readable record with the wrong password still says Wrong password', (await tryWith(good).then(async () => { try { await unlockVault('wrong password here'); return '' } catch (e) { return e.message } })) === 'Wrong password')
  localStorage.setItem('kailah.vault.v1', good)
  check('...and the intact record still unlocks', (await unlockVault('correct horse battery staple')) === M)
}

// --- every BIP39 phrase length restores (BL37) --------------------------------
{
  const { PHRASE_LENGTHS } = await import('../src/components/RestoreFlow.tsx')
  const { isValidMnemonic } = await import('../src/lib/keys.ts')
  const { generateMnemonic } = await import('@scure/bip39')
  const { wordlist } = await import('@scure/bip39/wordlists/english')
  const phrases = [128, 160, 192, 224, 256].map((bits) => generateMnemonic(wordlist, bits))
  check('the restore form takes 12, 15, 18, 21 and 24 words, and each length validates (15/18/21 read "Not a valid phrase")',
    PHRASE_LENGTHS.join() === '12,15,18,21,24' && phrases.every((p) => PHRASE_LENGTHS.includes(p.split(' ').length) && isValidMnemonic(p)))
}

// --- restore names a word that isn't on the list (audit 2026-12-16, r2journeys-4) ---
// It said only "Not a valid phrase — check spelling and order", so one misspelling in 24 words meant
// rechecking all 24, and a backup kept as each word's first four letters (steel plates) got the same.
// The phrases are the public BIP39 test vectors (abandon ×11 about, abandon ×23 art), misspelt.
{
  const restore = await import('../src/components/RestoreFlow.tsx')
  const keys = await import('../src/lib/keys.ts')
  const problem = (p) => (typeof restore.phraseProblem === 'function' ? restore.phraseProblem(p) : 'no phraseProblem')
  const p24 = [...Array(23).fill('abandon'), 'art']
  const typo = p24.map((w, i) => (i === 6 ? 'abandom' : w)).join(' ')
  const plates = p24.map((w) => w.slice(0, 4)).join(' ')
  const unknown = typeof keys.unknownWords === 'function' ? keys.unknownWords('Abandon  abandom aban xyz') : []
  check('PH1 keys.unknownWords lists each entry that isn\'t a list word, where it is, and the one word an entry of four letters or more begins',
    JSON.stringify(unknown) === JSON.stringify([{ position: 2, word: 'abandom' }, { position: 3, word: 'aban', suggestion: 'abandon' }, { position: 4, word: 'xyz' }]) &&
      typeof keys.unknownWords === 'function' && keys.unknownWords(M).length === 0, JSON.stringify(unknown))
  check('PH2 Restore names the misspelt word in a 24-word phrase, and for a backup of first letters, the word the first one begins and how many more are cut short',
    problem(typo) === 'Word 7, “abandom”, isn’t a recovery-phrase word.' &&
      problem(plates) === 'Word 1, “aban”, isn’t a recovery-phrase word. Did you mean “abandon”? 22 more words aren’t either.',
    `${problem(typo)} | ${problem(plates)}`)
  const swapped = M.split(' ').map((w, i) => (i === 3 ? 'ability' : w)).join(' ')
  const cyrillic = M.split(' ').map((w, i) => (i === 2 ? '\u0430bandon' : i === 5 ? 'aband\u200bon' : w)).join(' ')
  check('PH2b ...and a word that would show as a list word (a lookalike letter, an invisible character) is said to have a character other than a to z',
    problem(cyrillic) === 'Word 3, \u201c\u0430bandon\u201d, isn\u2019t a recovery-phrase word: it has a character other than the letters a to z. 1 more word isn\u2019t either.' &&
      !/other than the letters/.test(problem(typo)), problem(cyrillic))
  check('PH3 ...and when every word is on the list but the phrase fails its checksum, says so, without blaming spelling',
    !keys.isValidMnemonic(swapped) && problem(swapped) === 'Every word is on the list, but they don’t make a valid phrase. A word may be wrong or out of order, or words may be missing.', problem(swapped))
  check('PH4 ...and says nothing of a valid phrase, nor of one still short of a full length (on its way to 24 words)',
    problem(M) === null && problem(p24.join(' ')) === null && problem('abandon abandom abandon') === null && problem('') === null)
  const flow = (await import('node:fs')).readFileSync(new URL('../src/components/RestoreFlow.tsx', import.meta.url), 'utf8')
  check('PH5 the restore form shows that problem as its status', /const problem = phraseProblem\(normalized\)/.test(flow) && /\{problem !== null && <span className="status-bad">\{problem\}<\/span>\}/.test(flow))
}

// --- a biometric setup that fails gives its passkey back (BL39) ---------------
{
  const signals = []
  globalThis.location = { hostname: 'wallet.example' }
  const rawId = Uint8Array.from([1, 2, 3, 250, 251, 252]).buffer
  Object.defineProperty(globalThis, 'navigator', {
    value: { credentials: { create: async () => ({ rawId, getClientExtensionResults: () => ({ prf: { enabled: false } }) }) } },
    configurable: true,
    writable: true,
  })
  globalThis.PublicKeyCredential = { signalUnknownCredential: async (o) => void signals.push(o) }
  const { enrollBiometric } = await import('../src/lib/biometric.ts')
  let msg = ''
  try { await enrollBiometric(M) } catch (e) { msg = e.message }
  check('a passkey created by a setup that then failed is signalled unknown, so the device drops it (it was left behind)',
    /does not support biometric key protection/.test(msg) && signals.length === 1 && signals[0].rpId === 'wallet.example' && signals[0].credentialId === 'AQID-vv8', `${msg} / ${JSON.stringify(signals)}`)
  delete globalThis.PublicKeyCredential
  msg = ''
  try { await enrollBiometric(M) } catch (e) { msg = e.message }
  check('...and where the browser can\'t be asked, the message says where the leftover passkey is', /may be left in this device's passkey list/.test(msg), msg)
  check('...and nothing was stored', localStorage.getItem('kailah.biovault.v1') === null)

  // r2journeys-5 (audit 2026-12-16): the passkey is made (the first prompt), then the second prompt,
  // which reads its key, is cancelled. Chrome rejects that with this NotAllowedError, and Settings
  // showed its text, link and all, where the first prompt's cancel reads "Biometric prompt was cancelled."
  const chromeCancel = 'The operation either timed out or was not allowed. See: https://www.w3.org/TR/webauthn-2/#sctn-privacy-considerations-client.'
  const { biometricErrorMessage } = await import('../src/lib/biometric.ts')
  navigator.credentials = {
    create: async () => ({ rawId, getClientExtensionResults: () => ({ prf: { enabled: true } }) }),
    get: async () => { throw new DOMException(chromeCancel, 'NotAllowedError') },
  }
  globalThis.PublicKeyCredential = { signalUnknownCredential: async (o) => void signals.push(o) }
  const signalled = signals.length
  let thrown = null
  try { await enrollBiometric(M) } catch (e) { thrown = e }
  check('BL39b a setup whose second prompt (reading the new passkey\'s key) is cancelled says "Biometric prompt was cancelled.", as a cancelled first prompt does, not the browser\'s own text, and gives the passkey back',
    thrown?.message === 'Biometric prompt was cancelled.' && biometricErrorMessage(thrown) === 'Biometric prompt was cancelled.' &&
      signals.length === signalled + 1 && signals[signalled].credentialId === 'AQID-vv8', `${thrown?.message} / ${signals.length - signalled} signal(s)`)
  delete globalThis.PublicKeyCredential
  thrown = null
  try { await enrollBiometric(M) } catch (e) { thrown = e }
  check('BL39c ...and where the browser can\'t be asked to drop the passkey, the same words, then where the leftover passkey is',
    /^Biometric prompt was cancelled\. A passkey named "Kailah Wallet" may be left in this device's passkey list/.test(thrown?.message ?? '') && !/w3\.org|timed out/.test(thrown?.message ?? ''), thrown?.message)
  check('BL39d ...and nothing was stored', localStorage.getItem('kailah.biovault.v1') === null)
  delete globalThis.navigator
  delete globalThis.location
}

// --- a new wallet never replaces one another window set up (review 2026-10-28) --
{
  localStorage.removeItem('kailah.vault.v1')
  await saveVault(M, 'their password 1')
  const theirs = localStorage.getItem('kailah.vault.v1')
  let msg = ''
  try { await createVault(M, 'my password 123') } catch (e) { msg = e.message }
  check('Create/Restore refuses when a wallet already exists, and leaves it as it was', /another window/.test(msg) && localStorage.getItem('kailah.vault.v1') === theirs, msg)
  localStorage.removeItem('kailah.vault.v1')
  const mine = createVault(M, 'my password 123')
  await new Promise((r) => setTimeout(r, 0))
  localStorage.setItem('kailah.vault.v1', theirs) // the other window finished first, during this one's derivation
  msg = ''
  try { await mine } catch (e) { msg = e.message }
  check('...also when the other window saved its wallet while this one was still encrypting', /another window/.test(msg) && localStorage.getItem('kailah.vault.v1') === theirs, msg)
  localStorage.removeItem('kailah.vault.v1')
  await createVault(M, 'my password 123')
  check('...while with none there, it saves', (await unlockVault('my password 123')) === M)
}

// --- the shell and the wallet (BL40, BL41), read from the source -------------
{
  const { readFileSync } = await import('node:fs')
  const read = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8')
  const shell = read('Shell.tsx')
  check('an erase while a (slow) unlock runs wins: that unlock opens nothing (BL40)',
    /const erase = useCallback\(\(\) => \{\n    eraseEpochRef\.current \+= 1/.test(shell) &&
      /const erased = \(\) => epoch !== eraseEpochRef\.current \|\| !hasVault\(\)/.test(shell) && /onUnlockStart=\{handleUnlockStart\}/.test(shell))
  const app = read('App.tsx')
  check('the wallet zeroes its keys whenever it unmounts — a render error included — but not on StrictMode\'s rehearsal (BL41)',
    /if \(!mountedRef\.current\) wipeRef\.current\(\)/.test(app) && /mountedRef\.current = true/.test(app))
  // a render that throws before the first mount runs no unmount wipe: every
  // key is recorded with the shell as it is derived (review 2026-10-28)
  const derives = app.match(/\.derive(?:EvmKey|SolKey|TronKey)\(mnemonic|deriveAccount\(mnemonic/g) ?? []
  check('every key the wallet derives is recorded with the shell as it is derived (6 derivations, all registered)',
    derives.length === 6 && /derivedKeys\.add\(\(out\[chain\.id\] = deriveAccount\(mnemonic, chain\)\)\)/.test(app) &&
      /const key = evm\.lib\.deriveEvmKey\(mnemonic\)\n    derivedKeys\.add\(key\)/.test(app) &&
      (app.match(/derivedKeys\.add\(keys\.real\)\.add\(keys\.practice\)/g) ?? []).length === 2, `${derives.length} derivations`)
  check('the welcome screen follows a wallet another window sets up (shows its lock screen), and Create/Restore save through createVault',
    /else if \(e\.key === VAULT_STORAGE_KEY && e\.oldValue === null && mnemonicRef\.current === null\) \{\n\s*setVaultState\('locked'\)/.test(shell) &&
      /await createVault\(mnemonic, password\)/.test(read('components/CreateFlow.tsx')) && /await createVault\(normalized, password\)/.test(read('components/RestoreFlow.tsx')))
  check('...and the shell zeroes them on lock, on erase, when another window erased, and when the wallet throws while rendering',
    (shell.match(/sessionRef\.current\?\.wipe\(\)\n\s*zeroDerived\(\)/g) ?? []).length === 3 && /onError=\{zeroDerived\}/.test(shell) &&
      /componentDidCatch\(\): void \{\n    this\.props\.onError\?\.\(\)/.test(read('components/ChunkBoundary.tsx')))
}

// --- password policy ------------------------------------------------------
check('short password rejected', passwordProblem('abc12345') !== null)
check('common password rejected', passwordProblem('iloveyou') !== null && passwordProblem('password1') !== null)
check('obvious word in a short password rejected', passwordProblem('bitcoin2026') !== null)
check('single-class short password rejected', passwordProblem('abcdefghijkl') !== null)
check('four random words accepted', passwordProblem('correct horse battery staple') === null)
check('mixed 12-char accepted', passwordProblem('Tr0ub4dor&3x') === null)
check('strength: passphrase is strong', passwordStrength('correct horse battery staple') === 'strong')
check('strength: 10-char mixed is okay', passwordStrength('Abcdef1234') === 'okay', passwordStrength('Abcdef1234'))

// --- the secure store across windows (review 2026-12-09) -----------------------
// A re-read of a blob another window wrote must never undo a write THIS window
// made while the copy was decrypting: for the double-pay ledger that put an
// attempt's "failed" mark back to clean in memory while the disk kept it.
// The crossing is staged at the store's own decrypt call.
{
  const A = await import('../src/lib/securestore.ts')
  const B = await import('../src/lib/securestore.ts?window=vault-b')
  const realDecrypt = crypto.subtle.decrypt
  let duringDecrypt = null
  crypto.subtle.decrypt = function (...args) {
    const result = realDecrypt.apply(this, args)
    if (duringDecrypt !== null) duringDecrypt()
    return result
  }
  const N = 'statecache'
  await A.unlockSecureStore(M)
  await B.unlockSecureStore(M)
  A.secureSet(N, { v: 'a1' })
  await A.securePersisted(N)
  B.secureSet(N, { v: 'b1' })
  await B.securePersisted(N)
  await A.refreshSecure(N)
  check('S1 control: a re-read with no write of its own crossing it takes the other window\'s copy', A.secureGet(N)?.v === 'b1', JSON.stringify(A.secureGet(N)))

  B.secureSet(N, { v: 'b2' })
  await B.securePersisted(N)
  duringDecrypt = () => { duringDecrypt = null; A.secureSet(N, { v: 'a2' }) }
  await A.refreshSecure(N)
  check('S2 a write this window made while the re-read was decrypting is kept (the older copy used to replace it)', A.secureGet(N)?.v === 'a2', JSON.stringify(A.secureGet(N)))
  await A.securePersisted(N)
  await B.refreshSecure(N)
  check('S2b ...and it is what the disk holds, so memory and disk agree', B.secureGet(N)?.v === 'a2', JSON.stringify(B.secureGet(N)))

  B.secureSet(N, { v: 'b3' })
  await B.securePersisted(N)
  duringDecrypt = () => { duringDecrypt = null; A.secureRemove(N) }
  await A.refreshSecure(N)
  check('S3 a removal made while the re-read was decrypting stays removed', A.secureGet(N) === undefined, JSON.stringify(A.secureGet(N)))

  B.secureSet(N, { v: 'b4' })
  await B.securePersisted(N)
  let n = 0
  duringDecrypt = () => A.secureSet(N, { v: `a-busy-${++n}` })
  const t0 = Date.now()
  await A.refreshSecure(N)
  duringDecrypt = null
  check('S4 a window writing during every re-read: the re-read gives up (bounded) and memory keeps this window\'s newest write',
    A.secureGet(N)?.v === `a-busy-${n}` && n >= 2 && n <= 5 && Date.now() - t0 < 2000, `${n} reads, ${JSON.stringify(A.secureGet(N))}`)
  await A.securePersisted(N)

  // who the store belongs to: the ledger ties a broadcast's late writes to it
  const first = A.storeWallet()
  A.lockSecureStore()
  const locked = A.storeWallet()
  await A.unlockSecureStore(M)
  const again = A.storeWallet()
  await A.unlockSecureStore('legal winner thank year wave sausage worth useful legal winner thank yellow')
  const other = A.storeWallet()
  check('S5 the store names its wallet: the same across a lock and unlock, another for another wallet, none while locked',
    typeof first === 'string' && first.length >= 16 && again === first && locked === null && typeof other === 'string' && other !== first)
  check('S5b ...and the name is no secret: it is derived apart from the cache key and never stored',
    ![...store.values()].some((v) => typeof v === 'string' && (v.includes(first) || v.includes(other))))

  crypto.subtle.decrypt = realDecrypt
  A.lockSecureStore()
  B.lockSecureStore()
  for (const k of [...store.keys()]) if (k.startsWith('kailah.sec.')) store.delete(k)
}

// --- Erase leaves no kailah.* key (review 2026-10-29: it was checked only by hand) --
// Every storage key the code names is written; then the clear functions the
// Erase handler in Shell.tsx calls run, as Shell imports them. A key added
// anywhere in src/ that Erase doesn't clear fails this.
{
  const { readFileSync, readdirSync, statSync } = await import('node:fs')
  const { join } = await import('node:path')
  const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : /\.tsx?$/.test(f) ? [join(d, f)] : []))
  const named = new Set()
  for (const f of walk('src')) for (const m of readFileSync(f, 'utf8').matchAll(/'(kailah\.[A-Za-z0-9._-]+)'/g)) named.add(m[1])
  // kailah.sec.* is a prefix: one blob per name the secure store knows
  const sec = readFileSync('src/lib/securestore.ts', 'utf8')
  const names = /const KNOWN_NAMES = \[([^\]]+)\]/.exec(sec)[1].match(/'([a-z]+)'/g).map((n) => n.slice(1, -1))
  named.delete('kailah.sec.')
  for (const n of names) named.add(`kailah.sec.${n}`)

  const shell = readFileSync('src/Shell.tsx', 'utf8')
  const start = shell.indexOf('const erase = useCallback(() => {')
  const body = shell.slice(start, shell.indexOf('}, [])', start))
  // Shell's own imports: local name -> [module, exported name]
  const imports = new Map()
  for (const m of shell.matchAll(/import \{([^}]+)\} from '(\.\/[^']+)'/g)) {
    for (const part of m[1].split(',').map((x) => x.trim()).filter(Boolean)) {
      const [exported, local] = part.split(/\s+as\s+/)
      imports.set((local ?? exported).trim(), [m[2], exported.trim()])
    }
  }
  const ui = await import('../src/components/ui.ts')
  const calls = [...body.matchAll(/^\s+(?:void )?([A-Za-z]+)\(([^)]*)\)/gm)].map((m) => ({ name: m[1], arg: m[2].trim() }))
  // storage clears only: the device handle (ledger/) and React state are not storage
  const storageCalls = calls.filter((c) => imports.has(c.name) && !imports.get(c.name)[0].includes('/ledger/'))
  for (const k of named) localStorage.setItem(k, k === 'kailah.biovault.v1' ? '{}' : 'x')
  const ran = []
  for (const c of storageCalls) {
    const [mod, exported] = imports.get(c.name)
    const fn = (await import(`../src/${mod.slice(2)}.ts`))[exported]
    const arg = c.arg === '' ? [] : c.arg === 'false' ? [false] : [ui[c.arg]]
    await fn(...arg)
    ran.push(c.arg ? `${c.name}(${c.arg})` : `${c.name}()`)
  }
  const left = [...store.keys()].filter((k) => k.startsWith('kailah.'))
  check('Erase: every storage key the code names (and every secure-store blob) is gone afterwards',
    named.size >= 15 && left.length === 0, left.length ? `left: ${left.join(', ')}` : `${named.size} keys, cleared by ${ran.join(', ')}`)
  check('...and the Erase handler is what clears them (the calls were read from Shell.tsx, not listed here)',
    ran.includes('clearVault()') && ran.includes('clearSecureStore()') && ran.some((r) => r.startsWith('storageRemove(')))
}

console.log('--- the recovery phrase on screen ---')
{
  // Written down as "abstrac…", a word restores nothing (audit 2026-12-16, shell-1: at 360 px an
  // 8-letter word in positions 10-12 was cut off with an ellipsis, at 320 px every 8-letter word).
  const { readFileSync } = await import('node:fs')
  const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')
  const wordText = /\n\.word-text \{([^}]*)\}/.exec(css)?.[1] ?? null
  const at = css.indexOf('\n  .word-grid {')
  const mediaAt = at < 0 ? -1 : css.lastIndexOf('@media (max-width: ', at)
  const narrowPx = mediaAt < 0 ? 0 : Number(/^@media \(max-width: (\d+)px\)/.exec(css.slice(mediaAt))?.[1] ?? 0)
  const narrowGrid = at < 0 ? '' : (/^\n {2}\.word-grid \{([^}]*)\}/.exec(css.slice(at))?.[1] ?? '')
  const grid = readFileSync(new URL('../src/components/WordGrid.tsx', import.meta.url), 'utf8')
  check('Phrase: a word of the recovery phrase is never clipped on screen: .word-text hides no overflow and adds no ellipsis but wraps, and up to 400 px wide or more the grid has two columns, so every BIP39 word (8 letters at most) fits whole at 320 px; the grid shows each word in that element',
    wordText !== null && !/text-overflow|overflow:\s*hidden|white-space:\s*nowrap/.test(wordText) && /overflow-wrap: anywhere/.test(wordText) &&
      narrowPx >= 400 && /grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/.test(narrowGrid) && /<span className="word-text">\{w\}<\/span>/.test(grid),
    wordText === null ? 'no .word-text rule' : `two columns up to ${narrowPx} px`)
}

console.log('--- shell (audit 2026-12-16) ---')
{
  // shell-2: Lock pressed in one window left the wallet's other windows unlocked, keys in memory,
  // able to send, each waiting out its own idle timer. Read from the source, as the BL40/BL41
  // cases above are: the unlocked wallet can't run here (its chunk would scan the networks).
  const { readFileSync } = await import('node:fs')
  const read = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8')
  const shell = read('Shell.tsx')
  const name = /\nconst SESSION_CHANNEL = '([^']+)'\n/.exec(shell)?.[1] ?? null
  const opened = shell.indexOf('new BroadcastChannel(SESSION_CHANNEL)')
  const effectAt = opened < 0 ? -1 : shell.lastIndexOf('useEffect(() => {', opened)
  const effect = effectAt < 0 ? '' : shell.slice(effectAt, shell.indexOf('\n  }, [lock])', effectAt))
  const userLock = /\n  const userLock = useCallback\(\(\) => \{\n([^}]*)\n  \}, \[lock\]\)/.exec(shell)?.[1] ?? null
  check('SH2a Lock: a lock the user asks for reaches every window: the shell keeps a channel to its other windows (no storage key, so nothing for an erase to leave behind) and locks when one says "lock" while this one is unlocked',
    name !== null && !name.startsWith('kailah.') && /if \(typeof BroadcastChannel === 'undefined'\) return/.test(effect) &&
      /channel\.onmessage = \(e: MessageEvent\) => \{\n(?:\s*\/\/[^\n]*\n)?\s*if \(e\.data === 'lock' && mnemonicRef\.current !== null\) lock\(\)\n\s*\}/.test(effect) &&
      /return \(\) => \{\n\s*channelRef\.current = null\n\s*channel\.close\(\)/.test(effect) &&
      // ...and keeps the channel where userLock posts on it: without this one line the user's Lock
      // posts to nothing and every check above still reads true (final review 2026-12-16)
      /\n\s*channelRef\.current = channel\n/.test(effect) && /channelRef\.current\?\.postMessage\('lock'\)/.test(userLock ?? ''),
    name === null ? 'no channel' : `channel "${name}"`)
  // where each lock comes from: the user's (the wallet's Lock and Settings > Lock now, and the Lock
  // shown while the wallet loads) is sent; the idle auto-lock and a vault that changed are not
  const idleAt = shell.indexOf('// ---- auto-lock after 15 min')
  const idle = idleAt < 0 ? '' : shell.slice(idleAt, shell.indexOf('}, [vaultState, lock])', idleAt))
  const storageAt = shell.indexOf('const onStorage = (e: StorageEvent) => {')
  const storage = storageAt < 0 ? '' : shell.slice(storageAt, shell.indexOf("window.addEventListener('storage', onStorage)", storageAt))
  const app = read('App.tsx')
  const dash = read('components/Dashboard.tsx')
  const settings = read('components/SettingsModal.tsx')
  const uses = (text) => (text.match(/\bonLock\b/g) ?? []).length
  check('SH2b Lock: ...sent by the user\'s Lock alone, which posts "lock" and then locks: the wallet\'s onLock (its Lock button and Settings > Lock now, and nothing else calls it) is that lock, and so is the Lock shown while the wallet loads; the idle auto-lock and the vault-changed path lock their own window only, so an idle window never locks one in use',
    userLock !== null && /^\s*channelRef\.current\?\.postMessage\('lock'\)\n\s*lock\(\)$/.test(userLock) && (shell.match(/postMessage\(/g) ?? []).length === 1 &&
      /onLock=\{userLock\}/.test(shell) && /onClick=\{userLock\}/.test(shell) && !/onLock=\{lock\}|onClick=\{lock\}/.test(shell) &&
      /if \(overdue\(\)\) lock\(\)/.test(idle) && !/userLock|postMessage/.test(idle) && /\) lock\(\)/.test(storage) && !/userLock|postMessage/.test(storage) &&
      // the wallet hands onLock to those two buttons and calls it nowhere else (each file also names it as a prop)
      (app.match(/onLock=\{onLock\}/g) ?? []).length === 2 && uses(app) === 6 &&
      /aria-label="Lock wallet" onClick=\{onLock\}/.test(dash) && uses(dash) === 3 &&
      /onClick=\{\(\) => \{\n\s*closeAll\(\)\n\s*onLock\(\)\n\s*\}\}/.test(settings) && uses(settings) === 3,
    `onLock named ${uses(app)} times in App, ${uses(dash)} in Dashboard, ${uses(settings)} in Settings`)
}
{
  // shell-6: a biometric copy of the phrase belongs to the vault it was set up under. A setup still
  // in its passkey prompt when another window erased the wallet wrote the erased phrase back, and
  // the next wallet's Face ID opened the old wallet. The prompts are the fake's: each counts itself
  // and waits while its hold is set, as a prompt left open would.
  const { createVault, clearVault } = await import('../src/lib/vault.ts')
  const bio = await import('../src/lib/biometric.ts')
  const BIO = 'kailah.biovault.v1'
  const VAULT = 'kailah.vault.v1'
  const W2 = 'legal winner thank year wave sausage worth useful legal winner thank yellow'
  const signals = []
  const prompts = { create: 0, get: 0 }
  const held = { create: null, get: null }
  const hold = (prompt) => { let open = () => undefined; held[prompt] = new Promise((r) => { open = r }); return () => { held[prompt] = null; open() } }
  const prf = new Uint8Array(32).fill(7)
  globalThis.location = { hostname: 'wallet.example' }
  globalThis.PublicKeyCredential = { signalUnknownCredential: async (o) => void signals.push(o) }
  Object.defineProperty(globalThis, 'navigator', {
    value: {
      credentials: {
        create: async () => { prompts.create++; if (held.create) await held.create; return { rawId: Uint8Array.from([9, 9, 9]).buffer, getClientExtensionResults: () => ({ prf: { enabled: true } }) } },
        get: async () => { prompts.get++; if (held.get) await held.get; return { getClientExtensionResults: () => ({ prf: { results: { first: prf.slice().buffer } } }) } },
      },
    },
    configurable: true,
    writable: true,
  })
  const tick = () => new Promise((r) => setTimeout(r, 0))
  const settle = (p) => p.then((v) => ({ ok: v }), (e) => ({ error: e.message }))
  // the passkey a setup made was signalled unknown (its id is 09 09 09)
  const passkeyGiven = (n) => signals.length === n + 1 && signals[n].credentialId === 'CQkJ' && signals[n].rpId === 'wallet.example'
  // two wallets' vault records, made once and put in place as each case needs
  store.delete(VAULT)
  await createVault(M, 'first password 123')
  const vault1 = store.get(VAULT)
  store.delete(VAULT)
  await createVault(W2, 'second password 456')
  const vault2 = store.get(VAULT)
  const fresh = (vault) => { store.delete(BIO); if (vault === null) store.delete(VAULT); else store.set(VAULT, vault) }

  fresh(vault1)
  await bio.enrollBiometric(M)
  const stored = JSON.parse(store.get(BIO) ?? 'null')
  check('SH6a Biometric: set up with the wallet unlocked, it opens that wallet, and its copy of the phrase names the vault record it was set up under',
    stored?.vault === JSON.parse(vault1).salt && (await bio.biometricUnlock()) === M)

  fresh(vault1)
  let release = hold('create')
  let n = signals.length
  let enrolling = settle(bio.enrollBiometric(M))
  await tick()
  clearVault()
  bio.disableBiometric() // what Shell's erase does to these two keys, in the other window
  release()
  let got = await enrolling
  check('SH6b Biometric: a setup whose passkey prompt was still open when another window erased the wallet stores nothing (it wrote the erased phrase back), says why, and gives its passkey back',
    !store.has(BIO) && /changed in another window/.test(got.error ?? '') && passkeyGiven(n), JSON.stringify(got))

  fresh(vault1)
  n = signals.length
  const gets = prompts.get
  release = hold('get')
  enrolling = settle(bio.enrollBiometric(M))
  for (let i = 0; i < 50 && prompts.get === gets; i++) await tick() // the passkey is made and the key's prompt opens
  store.set(VAULT, vault2) // the other window erased this wallet and restored another
  release()
  got = await enrolling
  check('SH6c Biometric: ...and so does one whose wallet another window replaced with a new one while its second prompt was open (the new wallet\'s Face ID would have opened the erased one)',
    !store.has(BIO) && /changed in another window/.test(got.error ?? '') && passkeyGiven(n), JSON.stringify(got))

  fresh(null)
  const creates = prompts.create
  got = await settle(bio.enrollBiometric(M))
  check('SH6d Biometric: with no vault saved there is nothing to set up for: refused before any prompt', !store.has(BIO) && prompts.create === creates && /changed in another window/.test(got.error ?? ''), JSON.stringify(got))

  fresh(vault1)
  await bio.enrollBiometric(M)
  store.set(VAULT, vault2) // a copy left under another vault record
  n = signals.length
  const asked = prompts.get
  got = await settle(bio.biometricUnlock())
  check('SH6e Biometric: a copy set up under another vault record opens nothing (the old wallet opened beside the new one\'s vault): refused before the prompt, in words that say what to do, and removed, its passkey signalled unknown',
    got.ok === undefined && /no longer matches the wallet saved on this device/.test(got.error ?? '') && prompts.get === asked && !store.has(BIO) && !bio.hasBiometricVault() && passkeyGiven(n), JSON.stringify(got))

  fresh(vault1)
  await bio.enrollBiometric(M)
  release = hold('get')
  const unlocking = settle(bio.biometricUnlock())
  await tick()
  store.set(VAULT, vault2) // another window erased and restored another wallet while the prompt was open
  release()
  got = await unlocking
  check('SH6f Biometric: a vault replaced while the unlock\'s own prompt was open: the phrase read is not the saved wallet\'s, so the unlock opens nothing',
    got.ok === undefined && /changed in another window/.test(got.error ?? ''), JSON.stringify(got))

  fresh(vault1)
  await bio.enrollBiometric(M)
  const before = JSON.parse(store.get(BIO))
  delete before.vault
  store.set(BIO, JSON.stringify(before))
  got = await settle(bio.biometricUnlock())
  const kept = got.ok === M
  store.set(VAULT, '{"v":2,"kdf":') // damaged: nothing to tell by
  store.set(BIO, JSON.stringify({ ...before, vault: JSON.parse(vault1).salt }))
  got = await settle(bio.biometricUnlock())
  check('SH6g Biometric: control: a copy set up before the binding (it names no vault) still unlocks, and with the saved vault record unreadable a bound copy is neither refused nor removed (the shell opens nothing without a vault, and a damaged one keeps this way in)',
    kept && got.ok === M && store.has(BIO), JSON.stringify(got))

  // A v1 vault (versions before 2026-10-21) is upgraded to v2 with a new salt by the next password
  // unlock (the lock screen, or Settings > Reveal). Face ID set up under the v1 record was then
  // refused as another wallet's, removed, and its passkey signalled unknown, though the wallet is
  // the same (final review 2026-12-16, final-shell-4). The upgraded record names the one it replaced.
  const { vaultId, vaultUpgradedFrom } = await import('../src/lib/vault.ts')
  store.delete(BIO)
  await writeV1(M, 'legacy pass 123')
  const v1id = vaultId()
  await bio.enrollBiometric(M)
  const boundV1 = JSON.parse(store.get(BIO) ?? 'null')?.vault === v1id
  const signalsBefore = signals.length
  const upgradedTo = await unlockVault('legacy pass 123')
  const upgraded = vaultKdf() === 'argon2id' && vaultId() !== v1id && vaultUpgradedFrom() === v1id
  got = await settle(bio.biometricUnlock())
  check('SH6h Biometric: set up on a v1 vault, it still opens the wallet after a password unlock upgrades the vault to v2 with a new salt: the new record names the one it replaced, so the copy isn\'t refused, removed or its passkey signalled unknown',
    boundV1 && upgradedTo === M && upgraded && got.ok === M && store.has(BIO) && signals.length === signalsBefore, JSON.stringify(got))
  // the same upgrade landing while Face ID's own prompt is open (another window's password unlock)
  store.delete(BIO)
  await writeV1(M, 'legacy pass 123')
  await bio.enrollBiometric(M)
  release = hold('get')
  const duringUpgrade = settle(bio.biometricUnlock())
  await tick()
  await unlockVault('legacy pass 123')
  release()
  got = await duringUpgrade
  const midOk = got.ok === M
  // control: a new wallet's record names no record it replaced, so a copy bound to the old one is still refused
  store.set(VAULT, vault2)
  got = await settle(bio.biometricUnlock())
  check('SH6h2 Biometric: ...also when the upgrade lands while its own prompt is open; while a copy bound to that v1 record is still refused under another wallet\'s record, which names none it replaced',
    midOk && vaultUpgradedFrom() === null && got.ok === undefined && /no longer matches the wallet saved on this device/.test(got.error ?? '') && !store.has(BIO), `${midOk} ${JSON.stringify(got)}`)

  store.delete(BIO)
  store.delete(VAULT)
  delete globalThis.navigator
  delete globalThis.location
  delete globalThis.PublicKeyCredential
}
{
  // shell-5 and shell-9 run the project's own Modal (and its loading screen) with React, over a
  // page just large enough for them: focus is tracked (an element's focus() makes it the active
  // one), and the document keeps its keydown listeners, so a key is pressed as a browser would
  // press it: every listener on the document hears it, whoever stopped its propagation.
  const keyListeners = []
  let page = null
  class FakeElement {
    constructor(name, type = 1, ns = 'http://www.w3.org/1999/xhtml') {
      Object.assign(this, { nodeType: type, nodeName: name, tagName: name, namespaceURI: ns, childNodes: [], firstChild: null, lastChild: null, parentNode: null, style: {}, textContent: '', ownerDocument: page })
      this.attrs = new Map()
    }
    addEventListener() {}
    removeEventListener() {}
    appendChild(c) { return c }
    removeChild(c) { return c }
    insertBefore(c) { return c }
    setAttribute(k, v) { this.attrs.set(k, String(v)) }
    setAttributeNS(_ns, k, v) { this.attrs.set(k, String(v)) }
    removeAttribute(k) { this.attrs.delete(k) }
    getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null }
    hasAttribute(k) { return this.attrs.has(k) }
    contains() { return true }
    querySelectorAll() { return [] }
    get offsetParent() { return null }
    focus() { page.activeElement = this }
    blur() {}
  }
  page = new FakeElement('#document', 9)
  Object.assign(page, {
    visibilityState: 'visible',
    addEventListener: (type, fn) => { if (type === 'keydown') keyListeners.push(fn) },
    removeEventListener: (type, fn) => { const i = type === 'keydown' ? keyListeners.indexOf(fn) : -1; if (i !== -1) keyListeners.splice(i, 1) },
    createElement: (name) => new FakeElement(String(name).toUpperCase()),
    createElementNS: (ns, name) => new FakeElement(String(name), 1, ns),
    createTextNode: (t) => Object.assign(new FakeElement('#text', 3), { nodeValue: t }),
  })
  page.documentElement = new FakeElement('HTML')
  page.body = new FakeElement('BODY')
  page.body.style.overflow = ''
  page.activeElement = page.body
  const win = { addEventListener() {}, removeEventListener() {}, document: page, location: { protocol: 'https:' }, HTMLIFrameElement: class {}, getSelection: () => null, setTimeout, clearTimeout }
  page.defaultView = win
  const before = { window: globalThis.window, document: globalThis.document, HTMLElement: globalThis.HTMLElement, navigator: globalThis.navigator, act: globalThis.IS_REACT_ACT_ENVIRONMENT }
  if (globalThis.navigator === undefined) Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'node' }, configurable: true, writable: true })
  win.navigator = globalThis.navigator
  globalThis.window = win
  globalThis.document = page
  globalThis.HTMLElement = FakeElement
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const pause = (ms) => new Promise((r) => setTimeout(r, ms))
  const { createElement: h, Fragment, Suspense, lazy, act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { default: Modal } = await import('../src/components/Modal.tsx')
  const { ModalPending } = await import('../src/components/ChunkBoundary.tsx')
  const root = createRoot(new FakeElement('DIV'))
  const show = (el) => act(async () => { root.render(el) })
  const press = async (key) => {
    const e = { key, shiftKey: false, defaultPrevented: false, preventDefault() { this.defaultPrevented = true }, stopPropagation() {} }
    await act(async () => { for (const fn of [...keyListeners]) fn(e) })
    return e
  }
  const overflow = () => JSON.stringify(page.body.style.overflow)
  try {
    // shell-5: App's shape, the dashboard, then Settings, then the real-mode confirm over it, as
    // siblings. A lock replaces the whole wallet with the lock screen: both modals go at once.
    const Wallet = ({ settings, confirm }) => h(Fragment, null,
      h('div', null, 'dashboard'),
      settings ? h(Modal, { title: 'Settings', onClose() {} }, h('p', null, 'settings')) : null,
      confirm ? h(Modal, { title: 'Switch to real networks?', onClose() {} }, h('p', null, 'confirm')) : null)
    const view = ({ unlocked = true, settings = false, confirm = false } = {}) => (unlocked ? h(Wallet, { settings, confirm }) : h('div', null, 'lock screen'))
    const seen = []
    for (const step of [{}, { settings: true }, { settings: true, confirm: true }, { unlocked: false }]) {
      await show(view(step))
      seen.push(overflow())
    }
    check('SH5a Modal: two modals that go at once (a lock takes Settings and the real-mode confirm over it) leave the page scrolling; it stayed unscrollable until a reload',
      seen.join() === '"","hidden","hidden",""', seen.join(' → '))
    page.body.style.overflow = ''
    const turn = []
    for (const [open, then] of [[{ settings: true, confirm: true }, { settings: true }], [{ settings: true, confirm: true }, { confirm: true }]]) {
      await show(view(open))
      await show(view(then))
      turn.push(overflow())
      await show(view())
      turn.push(overflow())
    }
    check('SH5b Modal: closed one at a time, in either order, the page stays still while either is open and scrolls once both are closed',
      turn.join() === '"hidden","","hidden",""', turn.join(' → '))
    await show(view({ unlocked: false }))
    await show(view({ settings: true }))
    const one = overflow()
    await show(view())
    check('SH5c Modal: ...and after all that the count is back at none: one modal holds the page, and closing it lets it scroll', one === '"hidden"' && overflow() === '""', `${one} → ${overflow()}`)

    // shell-9: while a modal's chunk loads, its loading screen stood over the page with the focus
    // left on the button under it: Esc did nothing and Tab walked the controls hidden behind it.
    const button = new FakeElement('BUTTON')
    button.focus()
    let closed = 0
    await show(h(Fragment, null, h('div', null, 'dashboard'), h(ModalPending, { onClose: () => void closed++ })))
    const overlay = page.activeElement
    const took = overlay !== button && overlay.getAttribute('role') === 'status' && overlay.getAttribute('aria-label') === 'Loading' && overlay.getAttribute('tabindex') === '-1'
    const tab = await press('Tab')
    const held = tab.defaultPrevented && page.activeElement === overlay
    await press('Escape')
    check('SH9a Loading: while a modal\'s screen loads, the loading screen takes the focus from the button under it, Tab stays on it, and Esc gives up, as on a modal',
      took && held && closed === 1, `focus on ${page.activeElement === button ? 'the button' : (page.activeElement?.getAttribute?.('role') ?? '?')}, Tab ${tab.defaultPrevented ? 'held' : 'moved on'}, Esc closed it ${closed} time(s)`)
    await show(h('div', null, 'dashboard'))
    check('SH9b Loading: ...and once it goes, the focus is back on the button', page.activeElement === button)

    let settingsClosed = 0
    let pendingClosed = 0
    const settings = h(Modal, { title: 'Settings', onClose: () => void settingsClosed++ }, h('p', null, 'settings'))
    await show(h(Fragment, null, settings, h(ModalPending, { onClose: () => void pendingClosed++ })))
    await press('Escape')
    const first = `${pendingClosed}/${settingsClosed}`
    await show(h(Fragment, null, settings))
    await press('Escape')
    check('SH9c Loading: over an open modal, one Esc closes the loading screen alone, and the next the modal under it',
      first === '1/0' && pendingClosed === 1 && settingsClosed === 1, `first Esc closed loading/Settings ${first}`)
    await show(h('div', null, 'dashboard'))

    // the modal arrives: its chunk loads while the loading screen shows, then the modal takes its place
    button.focus()
    let arrive = () => undefined
    const arrived = new Promise((r) => { arrive = r })
    let sendClosed = 0
    const Send = lazy(() => arrived.then(() => ({ default: () => h(Modal, { title: 'Send', onClose: () => void sendClosed++ }, h('p', null, 'send')) })))
    await show(h(Fragment, null, h('div', null, 'dashboard'), h(Suspense, { fallback: h(ModalPending, { onClose() {} }) }, h(Send))))
    const loading = page.activeElement?.getAttribute?.('role') ?? '?'
    await act(async () => { arrive(); for (let i = 0; i < 100 && page.activeElement?.getAttribute?.('role') !== 'dialog'; i++) await pause(10) })
    const inModal = page.activeElement?.getAttribute?.('role') === 'dialog'
    await press('Escape')
    await show(h('div', null, 'dashboard'))
    check('SH9d Loading: when the modal arrives it takes the focus as before, Esc closes it, and the focus goes back to the button that opened it (the loading screen gives the focus back before the modal looks for it)',
      loading === 'status' && inModal && sendClosed === 1 && page.activeElement === button, `focus while loading: ${loading}, then ${inModal ? 'the modal' : 'not the modal'}, closed ${sendClosed}, back on the button: ${page.activeElement === button}`)
  } finally {
    await act(async () => root.unmount())
    for (const [k, v] of Object.entries({ window: before.window, document: before.document, HTMLElement: before.HTMLElement })) {
      if (v === undefined) delete globalThis[k]
      else globalThis[k] = v
    }
    if (before.navigator === undefined) delete globalThis.navigator
    globalThis.IS_REACT_ACT_ENVIRONMENT = before.act
  }
}

console.log("--- the device's clock put back while the wallet is open (2.9.3) ---")
{
  // The two timers that guard the screen went by the device's clock alone: half an hour's change
  // kept an idle wallet unlocked, and the recovery phrase on screen, for half an hour longer
  // (review 2026-12-23). The two effects themselves, lifted from their files, on made-up clocks:
  // `wall` is the device's, `page` the page's own, which may stand still while the device sleeps.
  const { readFileSync } = await import('node:fs')
  const { default: ts } = await import('typescript')
  const { stopwatch } = await import('../src/lib/elapsed.ts')
  const effect = (file, from, to) => {
    const text = readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8')
    const at = text.indexOf(from)
    if (at < 0) throw new Error(`${file} has no such effect`)
    return ts.transpileModule(text.slice(at, text.indexOf(to, at) + to.length), { compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext } }).outputText
  }
  const clocks = { wall: 1_760_000_000_000, page: 5_000 }
  const real = Date.now
  /** Runs one effect; gives what it listens to and its timer, and how to let time pass. */
  const start = (code, scope) => {
    const on = {}
    let tick = () => {}
    const listen = { addEventListener: (name, fn) => { on[name] = fn }, removeEventListener: () => {} }
    const window = { ...listen, setInterval: (fn) => { tick = fn; return 1 }, clearInterval: () => {} }
    const all = { useEffect: (run) => void run(), window, document: { ...listen, visibilityState: 'visible' }, stopwatch, ...scope }
    new Function(...Object.keys(all), code)(...Object.values(all))
    return { on, tick: () => tick(), pass: (ms, { asleep = false } = {}) => { clocks.wall += ms; if (!asleep) clocks.page += ms } }
  }
  Date.now = () => clocks.wall
  Object.defineProperty(performance, 'now', { value: () => clocks.page, configurable: true })
  const MINUTE = 60_000
  const idleLock = effect('Shell.tsx', "  useEffect(() => {\n    if (vaultState !== 'unlocked') return\n", '\n  }, [vaultState, lock])')
  const locksAfter = (steps) => {
    let locks = 0
    const run = start(idleLock, { vaultState: 'unlocked', AUTO_LOCK_MS: 15 * MINUTE, lock: () => locks++ })
    return steps(run, () => locks)
  }
  const idle = {
    steady: locksAfter((w, n) => { w.pass(14 * MINUTE); w.tick(); const before = n(); w.pass(MINUTE); w.tick(); return [before, n()] }),
    putBack: locksAfter((w, n) => { w.pass(5 * MINUTE); clocks.wall -= 30 * MINUTE; w.pass(9 * MINUTE); w.tick(); const before = n(); w.pass(MINUTE); w.tick(); return [before, n()] }),
    touchAfter: locksAfter((w, n) => { clocks.wall -= 30 * MINUTE; w.pass(15 * MINUTE); w.on.pointerdown(); return [n()] }),
    inUse: locksAfter((w, n) => { clocks.wall -= 30 * MINUTE; for (let i = 0; i < 4; i++) { w.pass(10 * MINUTE); w.on.keydown(); w.tick() } return [n()] }),
    asleep: locksAfter((w, n) => { w.pass(20 * MINUTE, { asleep: true }); w.on.visibilitychange(); return [n()] }),
  }
  check('CK1 the idle auto-lock comes 15 minutes after the last touch with the device\'s clock put back half an hour, as with it left alone, and the first touch after that locks; a wallet in use stays open, and time asleep, when the page\'s own clock may stand still, counts as ever',
    JSON.stringify(idle) === JSON.stringify({ steady: [0, 1], putBack: [0, 1], touchAfter: [1], inUse: [0], asleep: [1] }), JSON.stringify(idle))
  const countdown = effect('components/SettingsModal.tsx', '  useEffect(() => {\n    if (phrase === null) return\n', '\n  }, [phrase])')
  const shownFor = (change) => {
    const seen = { phrase: 'the words', left: null }
    const w = start(countdown, {
      phrase: 'the words', REVEAL_SECONDS: 60, seconds: String, setPhrase: (v) => { seen.phrase = v }, setSecondsLeft: (v) => { seen.left = v },
      setPhraseShown: () => {}, setRevealPassword: () => {}, setRevealNote: () => {},
    })
    let s = 0
    while (seen.phrase !== null && s < 3_600) {
      if (s === 10) clocks.wall += change
      w.pass(1_000)
      s++
      w.tick()
    }
    return s
  }
  const seconds = [shownFor(0), shownFor(-30 * MINUTE)]
  check('CK2 ...and the recovery phrase leaves the screen after its 60 seconds, the clock put back or not', seconds.join(' ') === '60 60', `${seconds.join(' and ')} s`)
  Date.now = real
  delete performance.now
}

console.log(failures === 0 ? '\nAll vault checks passed.' : `\n${failures} CHECK(S) FAILED.`)
process.exit(failures === 0 ? 0 : 1)
