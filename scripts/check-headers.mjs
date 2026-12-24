// check-headers.mjs — OFFLINE. The delivery headers (review 2026-10-29):
//   A. both copies of the security headers (public/_headers and
//      .netlify/netlify.toml) carry the same seven headers, value for value;
//      docs/extension.md quotes each as it is, and its step for a new
//      provider host names every file B holds to the CSP;
//   B. the CSP's connect-src lists EXACTLY the hosts the code fetches from:
//      every provider, RPC, explorer API, price service, Jupiter and the swap
//      network's two servers, read from the modules' own configs, and nothing
//      else; every fetch call site in src/ is one of the modules counted, and
//      asks the browser to keep no copy of the answer (cache: 'no-store';
//      viem's transport too) unless it is a price; PRIVACY.md names each host;
//   C. the mirror's nginx rewrite (deploy/nginx-site.awk, run here with this
//      machine's awk on a sample site file): every location carries every
//      header, HTML gets "Cache-Control: no-cache", a location's own
//      Cache-Control survives, old values are replaced, a second run changes
//      nothing, and a location whose `{` isn't on its line stops the run;
//      the marketing site's mirror (deploy/site-redeploy.sh, its server block
//      deploy/nginx-site-marketing.conf) goes through the same rewrite from
//      site/_headers under its own map variable, with no fallback page;
//   D. verify:live and the redeploy script check that pages aren't cached;
//   E. the health check (npm run check:health) covers every host in the CSP,
//      and reads answers rightly: a server that can only say which network it
//      is fails it (cloudflare-eth.com's real answers, 2026-10-30), a backup
//      that 404s address lookups fails it (emzy's testnet4), and a rate limit
//      or a bot check doesn't; the swap network's two servers are the one job
//      that needs both, and a pair the network has halted is a note, as is a
//      coin whose payouts it has paused; a server that no longer lists the
//      settings the wallet reads, or answers a named block with another
//      block's list, fails; a server saying its own copy of the chain is
//      behind gives no usable answer, as the wallet reads it, never a broken
//      one (E9d2); once a fee name is set its record is judged by the
//      wallet's own rule (E9i to E9p); browsers at all three places the
//      wallet runs must be able to read every call to the swap servers, and
//      the first call of every other service (E9q), and the runner's probe
//      reaches that check whenever every call was ok, and only then (E9q2);
//   F. what PRIVACY.md says (audit 2026-12-16): every storage key the code
//      writes is one it describes, and each written in the clear is in its
//      list of unencrypted settings; every README section it points to is
//      there; its Ledger line covers every request the Ledger code makes;
//   G. index.html says something when the app's script doesn't load: words
//      and a reload link inside #root, hidden for a normal start's first
//      seconds, kept by the extension's rewrite, and in both builds' pages
//      when they are built (CI builds them first; audit 2026-12-16).
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync, spawnSync } from 'node:child_process'

globalThis.localStorage ??= { getItem: () => null, setItem: () => {}, removeItem: () => {} }

let failures = 0
const check = (name, cond, detail = '') => {
  if (!cond) failures++
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
}
const read = (f) => readFileSync(f, 'utf8')

/** The `/*` block of a Netlify _headers file (public/_headers by default), as [name, value] pairs. */
function headersFile(file = 'public/_headers') {
  const out = []
  let inBlock = false
  for (const line of read(file).split('\n')) {
    if (/^\/\*\s*$/.test(line)) inBlock = true
    else if (inBlock && /^\s+[A-Za-z-]+:/.test(line)) {
      const m = /^\s+([A-Za-z-]+):\s*(.*)$/.exec(line)
      out.push([m[1], m[2].trim()])
    } else if (inBlock && line.trim() && !/^\s/.test(line)) inBlock = false
  }
  return out
}
/** The [headers.values] table of .netlify/netlify.toml. */
function netlifyHeaders() {
  const toml = read('.netlify/netlify.toml')
  const block = toml.slice(toml.indexOf('[headers.values]') + '[headers.values]'.length)
  const out = []
  for (const line of block.split('\n')) {
    if (/^\s*\[/.test(line)) break
    const m = /^\s*([A-Za-z-]+)\s*=\s*"(.*)"\s*$/.exec(line)
    if (m) out.push([m[1], m[2]])
  }
  return out
}

console.log('--- A. both copies of the security headers ---')
const headers = headersFile()
const netlify = netlifyHeaders()
{
  const fmt = (h) => h.map(([n, v]) => `${n}: ${v}`).sort().join('\n')
  check('A1 public/_headers lists the seven security headers', headers.length === 7, headers.map(([n]) => n).join(', '))
  check('A2 .netlify/netlify.toml carries the same seven, value for value', fmt(headers) === fmt(netlify), `${netlify.length} in netlify.toml`)

  // docs/extension.md says what each web header becomes in the extension (audit 2026-12-16, docs-7):
  // its table quoted a Permissions-Policy without hid and usb, the Ledger's WebHID and WebUSB, and its
  // step for a new provider host left out PRIVACY.md, which B4 fails without.
  const extDoc = read('docs/extension.md')
  const table = extDoc.slice(extDoc.indexOf('| Web app (`public/_headers`) |'), extDoc.indexOf('**Permissions-Policy.**'))
  const quoted = [...table.matchAll(/^\| `([A-Za-z-]+)(?:: ([^`]+))?`/gm)].map((m) => [m[1], m[2]])
  const misquoted = quoted.filter(([n, v]) => v !== undefined && headers.find(([h]) => h === n)?.[1] !== v).map(([n, v]) => `${n}: ${v}`)
  const unlisted = headers.map(([n]) => n).filter((n) => !quoted.some(([q]) => q === n))
  check('A3 docs/extension.md\'s table of what differs in the extension has a row for each of the seven headers, and quotes each value as public/_headers has it',
    quoted.length === 7 && misquoted.length === 0 && unlisted.length === 0, [...misquoted.map((q) => `quotes ${q}`), ...unlisted.map((n) => `no row for ${n}`)].join('; ') || `${quoted.length} rows`)
  const step = /\*\*New provider host\.\*\*([\s\S]*?)\n- \*\*/.exec(extDoc)?.[1] ?? ''
  check('A4 docs/extension.md\'s step for a new provider host names every file B holds to the CSP: both copies of the headers, and PRIVACY.md with a new effective date',
    ['`public/_headers`', '`.netlify/netlify.toml`', '`PRIVACY.md`'].every((f) => step.includes(f)) && /effective date/.test(step), step.replace(/\s+/g, ' ').trim().slice(0, 90))
}

console.log('--- B. connect-src is exactly the hosts the code fetches from ---')
const csp = headers.find(([n]) => n === 'Content-Security-Policy')[1]
const connect = new Set(/connect-src([^;]*)/.exec(csp)[1].trim().split(/\s+/).filter((h) => h !== "'self'"))
{
  const { CHAINS } = await import('../src/lib/networks.ts')
  const { EVM_CHAINS } = await import('../src/lib/evm.ts')
  const { SOL_CHAINS } = await import('../src/lib/sol.ts')
  const { TRON_CHAINS } = await import('../src/lib/tron.ts')
  const { XSWAP_SERVERS } = await import('../src/lib/xswapcfg.ts')
  const origin = (u) => new URL(u).origin
  const used = new Map() // origin -> where
  const add = (u, where) => used.set(origin(u), where)
  for (const c of Object.values(CHAINS)) for (const p of c.providers) for (const b of [p.base, p.broadcastBase]) if (b) add(b, `${c.id} provider`)
  for (const c of Object.values(EVM_CHAINS)) {
    for (const r of c.rpcs) add(r, `${c.id} RPC`)
    if (c.blockscoutBase) add(c.blockscoutBase, `${c.id} Blockscout`)
  }
  for (const c of Object.values(SOL_CHAINS)) for (const r of c.rpcs) add(r, `${c.id} RPC`)
  for (const c of Object.values(TRON_CHAINS)) add(c.api, `${c.id} API`)
  // prices.ts and solswap.ts build their URLs inline: every https origin in them is fetched
  for (const f of ['prices.ts', 'solswap.ts']) {
    for (const m of read(`src/lib/${f}`).matchAll(/https:\/\/[a-z0-9.-]+/g)) add(m[0], f)
  }
  // xswap.ts builds every URL from the server list in xswapcfg.ts (B3c)
  for (const server of XSWAP_SERVERS) add(server.base, `swap server (${server.name})`)
  const missing = [...used.keys()].filter((o) => !connect.has(o))
  const extra = [...connect].filter((o) => !used.has(o))
  check('B1 every host the code fetches from is in connect-src', missing.length === 0, missing.map((o) => `${o} (${used.get(o)})`).join(', ') || `${used.size} hosts`)
  check('B2 ...and connect-src lists nothing the code doesn\'t fetch from (a stale host is an open door)', extra.length === 0, extra.join(', '))

  // Every fetch call site is in a module counted above, so a new one can't
  // reach a host this check doesn't know about.
  const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : /\.tsx?$/.test(f) ? [join(d, f)] : []))
  const counted = ['src/lib/esplora.ts', 'src/lib/blockcypher.ts', 'src/lib/bitcore.ts', 'src/lib/sochain.ts', 'src/lib/evm.ts', 'src/lib/sol.ts', 'src/lib/tron.ts', 'src/lib/prices.ts', 'src/lib/solswap.ts', 'src/lib/xswap.ts']
  const sites = walk('src').filter((f) => /\bfetch\(/.test(read(f)))
  const stray = sites.filter((f) => !counted.includes(f))
  check('B3 every fetch call in src/ is in a module whose hosts B1 counts', stray.length === 0, stray.join(', ') || sites.length + ' modules')
  const evmSrc = read('src/lib/evm.ts')
  check('B3b the EVM engine fetches only from its RPCs and Blockscout (viem transports over chain.rpcs)',
    /chain\.rpcs\.map\(\(url\) => pausableHttp\(url, chain\.rpcs\)\)/.test(evmSrc) && [...evmSrc.matchAll(/fetch\(([^,)]*)/g)].every((m) => /^url$/.test(m[1])) &&
      [...evmSrc.matchAll(/explorerGet\(([^,)]*)/g)].map((m) => m[1]).join() === 'url: string,url' &&
      [...evmSrc.matchAll(/explorerItems<[A-Za-z]+>\(([^,)]*)/g)].map((m) => /^url: string$/.test(m[1]) ? 'itself' : /^`\$\{(?:chain\.blockscoutBase|base)\}\//.test(m[1])).join() === 'itself,true,true,true' &&
      /const base = blockscoutBase\(chain\)\n/.test(evmSrc) && /function blockscoutBase\(chain: EvmChainConfig\): string \| undefined \{\n  return chain\.blockscoutBase\n\}/.test(evmSrc))
  // The swap module's hosts are counted from XSWAP_SERVERS, not scanned from its
  // text as prices.ts and solswap.ts are. So it may hold no address of its own:
  // a URL written into it would be a host B1 never counted. And it must be the
  // module that calls them, or B1 counted two hosts nothing asks.
  const xswapSrc = existsSync('src/lib/xswap.ts') ? read('src/lib/xswap.ts') : null
  const ownUrls = xswapSrc === null ? [] : [...xswapSrc.matchAll(/(?:https?|wss?):\/\/[^\s'"`)]*/gi)].map((m) => m[0])
  check('B3c the swap module (xswap.ts) calls the swap network and names no host itself: no "https://" anywhere in it, code or comment, and its servers are XSWAP_SERVERS from xswapcfg.ts',
    xswapSrc !== null && sites.includes('src/lib/xswap.ts') && ownUrls.length === 0 && /import \{[^}]*\bXSWAP_SERVERS\b[^}]*\} from '\.\/xswapcfg'/.test(xswapSrc),
    xswapSrc === null ? 'src/lib/xswap.ts is not there' : ownUrls.join(', '))
  // ...and the list it reads holds the two servers and no other web address,
  // comments included (xswapcfg.ts says so of itself)
  const cfgUrls = [...read('src/lib/xswapcfg.ts').matchAll(/(?:https?|wss?):\/\/[^\s'"`)]*/gi)].map((m) => m[0])
  check('B3d xswapcfg.ts holds the swap servers\' addresses and no other', cfgUrls.join() === XSWAP_SERVERS.map((s) => s.base).join(), cfgUrls.join(', '))

  // The browser keeps no copy of a data service's answer (audit 2026-12-16, r2storage-1). The
  // requests name the wallet's addresses (…/address/<a>/txs, Blockscout's /addresses/0x…,
  // TronGrid's /v1/accounts/T…, Jupiter's &taker=), and the browser's own cache is on disk in the
  // clear, where neither a lock nor an erase reaches. So every fetch call in a module B3 counts
  // passes cache: 'no-store' in an object literal of its own, with nothing after it that could put
  // another mode back (a spread, another cache); viem's transport, which evm.ts alone builds, passes
  // it through fetchOptions, and viem hands it on to fetch. prices.ts alone is left to the browser's
  // cache: a price names a coin, never anything of the wallet's, and B3f holds it to that.
  {
    const ts = (await import('typescript')).default
    const ast = (f) => ts.createSourceFile(f, read(f), ts.ScriptTarget.Latest, true, f.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
    const nodes = (sf, keep) => {
      const out = []
      const visit = (n) => {
        if (keep(n)) out.push(n)
        ts.forEachChild(n, visit)
      }
      visit(sf)
      return out
    }
    const at = (sf, n) => `${sf.fileName}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}`
    const keyOf = (p) => (p.name !== undefined && (ts.isIdentifier(p.name) || ts.isStringLiteralLike(p.name)) ? p.name.text : undefined)
    /** What an object literal ends up holding for `key`, when its last word on it is a plain `key: value` (a spread or a computed key after it could say otherwise). */
    const lastSaid = (obj, key) => {
      if (obj === undefined || !ts.isObjectLiteralExpression(obj)) return undefined
      const last = obj.properties.findLast((p) => keyOf(p) === undefined || keyOf(p) === key)
      return last !== undefined && ts.isPropertyAssignment(last) && keyOf(last) === key ? last.initializer : undefined
    }
    const noStore = (obj) => {
      const v = lastSaid(obj, 'cache')
      return v !== undefined && ts.isStringLiteralLike(v) && v.text === 'no-store'
    }
    const isFetchCall = (n) =>
      ts.isCallExpression(n) &&
      ((ts.isIdentifier(n.expression) && n.expression.text === 'fetch') || (ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'fetch'))
    /** `fetch` handed on rather than called (const get = fetch), which no call site would show. */
    const fetchPassedOn = (n) => {
      if (!ts.isIdentifier(n) || n.text !== 'fetch') return false
      const p = n.parent
      if ((ts.isCallExpression(p) && p.expression === n) || ts.isTypeOfExpression(p)) return false
      if (ts.isPropertyAccessExpression(p) && p.name === n) return !(ts.isCallExpression(p.parent) && p.parent.expression === p)
      if ((ts.isPropertyAssignment(p) || ts.isPropertyDeclaration(p) || ts.isMethodDeclaration(p) || ts.isPropertySignature(p) || ts.isMethodSignature(p)) && p.name === n) return false
      for (let q = p; q !== undefined; q = q.parent) if (ts.isTypeNode(q)) return false
      return true
    }

    const providerModules = counted.filter((f) => f !== 'src/lib/prices.ts')
    const kept = []
    let calls = 0
    for (const f of providerModules) {
      const sf = ast(f)
      for (const call of nodes(sf, isFetchCall)) {
        calls++
        if (!noStore(call.arguments[1])) kept.push(at(sf, call))
      }
      for (const id of nodes(sf, fetchPassedOn)) kept.push(`${at(sf, id)} (fetch handed on)`)
    }
    check('B3e every request to a data service asks the browser to keep no copy of the answer: each fetch call in the modules B3 counts, prices.ts aside, passes cache: \'no-store\', with nothing after it in its options',
      calls > 0 && kept.length === 0, kept.length > 0 ? `no no-store at ${kept.join(', ')}` : `${calls} calls in ${providerModules.length} modules`)

    const pricesSf = ast('src/lib/prices.ts')
    const COIN = new Set(['encodeURIComponent(symbol)', 'id', 'product'])
    const priceCalls = nodes(pricesSf, isFetchCall)
    const priceOdd = priceCalls
      .filter((c) => {
        const [url, init, ...rest] = c.arguments
        const parts = ts.isTemplateExpression(url) ? url.templateSpans.map((s) => s.expression.getText(pricesSf)) : ts.isStringLiteralLike(url) ? [] : null
        const plainGet = init === undefined || (ts.isObjectLiteralExpression(init) && init.properties.every((p) => keyOf(p) !== undefined && !['method', 'body', 'headers'].includes(keyOf(p))))
        return parts === null || !parts.every((p) => COIN.has(p)) || !plainGet || rest.length > 0
      })
      .map((c) => at(pricesSf, c))
      .concat(nodes(pricesSf, fetchPassedOn).map((id) => `${at(pricesSf, id)} (fetch handed on)`))
    check('B3f ...the one module left to the browser\'s cache, prices.ts, sends nothing of the wallet\'s: each of its fetches is a plain GET whose URL names only the coin',
      priceCalls.length > 0 && priceOdd.length === 0, priceOdd.join(', ') || `${priceCalls.length} calls`)

    // viem's client and transport makers: only evm.ts may import them, and only these three
    const VIEM_NET = new Set(['http', 'webSocket', 'custom', 'ipc', 'fallback', 'createClient', 'createPublicClient', 'createWalletClient', 'createTestClient'])
    const EVM_MAY = new Set(['http', 'fallback', 'createPublicClient'])
    const viemOdd = []
    for (const f of walk('src')) {
      for (const d of ast(f).statements.filter(ts.isImportDeclaration)) {
        if (!/^viem(\/|$)/.test(d.moduleSpecifier.text)) continue
        const b = d.importClause?.namedBindings
        if (b !== undefined && ts.isNamespaceImport(b)) viemOdd.push(`${f} imports all of viem`)
        else if (b !== undefined) {
          for (const e of b.elements) {
            const name = (e.propertyName ?? e.name).text
            if (VIEM_NET.has(name) && !(f === 'src/lib/evm.ts' && EVM_MAY.has(name))) viemOdd.push(`${f} imports ${name}`)
          }
        }
      }
    }
    const evmSf = ast('src/lib/evm.ts')
    const httpCalls = nodes(evmSf, (n) => ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'http')
    for (const c of httpCalls) if (!noStore(lastSaid(c.arguments[1], 'fetchOptions'))) viemOdd.push(`no no-store in fetchOptions at ${at(evmSf, c)}`)
    check('B3g ...viem\'s transport asks the same: evm.ts alone builds one, and each http() gives cache: \'no-store\' in fetchOptions',
      httpCalls.length > 0 && viemOdd.length === 0, viemOdd.join(', ') || `${httpCalls.length} http() in evm.ts`)

    // ...and viem hands it on: a request through the EVM client, answered here
    const { getEvmClient } = await import('../src/lib/evm.ts')
    const realFetch = globalThis.fetch
    const modes = []
    let answer
    globalThis.fetch = async (_url, init) => {
      modes.push(init?.cache)
      const { id } = JSON.parse(init.body)
      return new Response(JSON.stringify({ jsonrpc: '2.0', id, result: '0x10' }), { headers: { 'Content-Type': 'application/json' } })
    }
    try {
      answer = await getEvmClient(EVM_CHAINS.base).request({ method: 'eth_blockNumber' })
    } catch (e) {
      answer = e?.shortMessage ?? String(e)
    } finally {
      globalThis.fetch = realFetch
    }
    check('B3h ...and viem hands it on: a request through the EVM client reaches fetch with cache \'no-store\'',
      answer === '0x10' && modes.length > 0 && modes.every((m) => m === 'no-store'), `answer ${answer}; cache ${modes.map((m) => m ?? 'unset').join(', ') || 'no request made'}`)
  }

  const privacy = read('PRIVACY.md')
  const unnamed = [...connect].map((o) => new URL(o).host).filter((h) => !privacy.includes(h))
  check('B4 PRIVACY.md names every host the wallet can reach', unnamed.length === 0, unnamed.join(', '))
  check('B5 the second Solana server is Pocket Network\'s gateway, in the CSP and the privacy policy',
    connect.has('https://solana.api.pocket.network') && /solana\.api\.pocket\.network/.test(privacy) && /Pocket Network/.test(privacy))
  check('B5b so is Ethereum\'s (2026-10-30), and the dead cloudflare-eth.com is gone from the code, the CSP and the policy',
    EVM_CHAINS.ethereum.rpcs.join() === 'https://ethereum-rpc.publicnode.com,https://eth.api.pocket.network' &&
      connect.has('https://eth.api.pocket.network') && /eth\.api\.pocket\.network/.test(privacy) &&
      !connect.has('https://cloudflare-eth.com') && !privacy.includes('cloudflare-eth.com') && !/rpcs:.*cloudflare/.test(evmSrc))
  // Two operators, because the vault a swap pays must be named by both
  // (xswap.ts pickVault). rest.cosmos.directory looked like a second one and
  // relays the first: its answers carried Liquify's own rate-limit headers.
  check('B6 the swap network\'s servers are two operators\' (2026-12-08), Liquify\'s first and then Keplr\'s, each a bare https base, in the CSP and named with its operator in the privacy policy; rest.cosmos.directory, a relay of the first, is in neither',
    XSWAP_SERVERS.map((s) => s.base).join() === 'https://gateway.liquify.com/chain/thorchain_api,https://lcd-thorchain.keplr.app' &&
      XSWAP_SERVERS.every((s) => /^https:\/\/[a-z0-9.-]+(?:\/[a-z0-9_]+)*$/.test(s.base) && typeof s.name === 'string' && s.name !== '') &&
      connect.has('https://gateway.liquify.com') && connect.has('https://lcd-thorchain.keplr.app') &&
      /gateway\.liquify\.com\s+\(Liquify\)/.test(privacy) && /lcd-thorchain\.keplr\.app\s+\(Keplr\)/.test(privacy) &&
      !csp.includes('cosmos.directory') && !privacy.includes('cosmos.directory'),
    XSWAP_SERVERS.map((s) => `${s.name} ${s.base}`).join(', '))
}

console.log('--- C. the mirror\'s nginx rewrite (deploy/nginx-site.awk) ---')
{
  const script = read('deploy/vps-redeploy.sh')
  // the deploy script's own _headers -> add_header converter, run here as it runs there
  const conv = /awk '\n([\s\S]*?)\n' public\/_headers > "\$HEADERS_FILE"/.exec(script)
  check('C0 the redeploy script builds its add_header lines from public/_headers', conv !== null)
  const hdrs = execFileSync('awk', [conv[1], 'public/_headers'], { encoding: 'utf8' }).replace(/\n$/, '')
  const managed = hdrs.split('\n').map((l) => /add_header ([A-Za-z-]+) /.exec(l)[1]).join(' ')
  const gz = '    # kailah-gzip: managed by deploy/vps-redeploy.sh\n    gzip on;'
  const dir = mkdtempSync(join(tmpdir(), 'kailah-nginx-'))
  writeFileSync(join(dir, 'headers.conf'), hdrs + '\n')
  writeFileSync(join(dir, 'gzip.conf'), gz + '\n')
  const rewrite = (conf, hdrsfile = join(dir, 'headers.conf')) => {
    const f = join(dir, 'site.conf')
    writeFileSync(f, conf)
    return spawnSync('awk', ['-v', `hdrsfile=${hdrsfile}`, '-v', `gzfile=${join(dir, 'gzip.conf')}`, '-v', `managed=${managed}`, '-f', 'deploy/nginx-site.awk', f], { encoding: 'utf8' })
  }
  const SITE = [
    'server {',
    '    server_name wallet.example;',
    '    root /var/www/wallet;',
    '    add_header X-Frame-Options "SAMEORIGIN" always;',
    '    add_header Content-Security-Policy "default-src *" always;',
    '    gzip on;',
    '    location / {',
    '        try_files $uri $uri/ /index.html;',
    '    }',
    '    location /assets/ {',
    '        add_header Cache-Control "public, max-age=31536000, immutable";',
    '    }',
    '    location = /sw.js {',
    '        add_header Cache-Control "no-cache";',
    '    }',
    '}',
    '',
  ].join('\n')
  const once = rewrite(SITE)
  const out = once.stdout
  const lines = out.split('\n')
  const count = (re) => lines.filter((l) => re.test(l)).length
  check('C1 the rewrite runs (exit 0)', once.status === 0, once.stderr.trim())
  check('C2 the HTML cache map comes first, once, in http context: text/html gets no-cache, everything else nothing',
    lines[0] === 'map $sent_http_content_type $kailah_html_cache { ~^text/html "no-cache"; default ""; } # kailah-html-cache' && count(/^map /) === 1)
  const blocks = 1 + count(/^\s*location\s/) // the server block and each location
  const everyHeader = headers.every(([n, v]) => count(new RegExp(`^\\s+add_header ${n} "${v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}" always;$`)) === blocks)
  check('C3 every security header, at its _headers value, is in the server block and at the top of every location', everyHeader, `${blocks} blocks`)
  check('C4 so is the HTML cache line, once per block', count(/add_header Cache-Control \$kailah_html_cache always; # kailah-html-cache$/) === blocks)
  check('C5 the old values are gone (X-Frame-Options SAMEORIGIN, a wildcard CSP), and gzip appears once, as the managed block',
    !/SAMEORIGIN|default-src \*/.test(out) && count(/^\s*gzip on;/) === 1)
  check('C6 a location\'s own Cache-Control survives (/assets/ immutable, /sw.js no-cache)',
    /add_header Cache-Control "public, max-age=31536000, immutable";/.test(out) && /add_header Cache-Control "no-cache";/.test(out))
  const twice = rewrite(out)
  check('C7 a second run changes nothing', twice.status === 0 && twice.stdout === out)
  const bad = rewrite(SITE.replace('    location / {', '    location /\n    {'))
  check('C8 a location whose { isn\'t on its own line stops the run (exit 3)', bad.status === 3, `exit ${bad.status}`)
  const empty = rewrite(SITE, join(dir, 'missing.conf'))
  check('C8b a headers file that can\'t be read stops the run (exit 4) instead of writing a site with no security headers', empty.status === 4, `exit ${empty.status}`)
  rmSync(dir, { recursive: true, force: true })
  check('C9 the redeploy script ships the rewrite file and checks the page for no-cache after reloading',
    /scp [^\n]*deploy\/nginx-site\.awk/.test(script) && /-v hdrsfile=\/tmp\/wallet-headers\.conf -v gzfile=\/tmp\/wallet-gzip\.conf/.test(script) &&
      /-f \/tmp\/wallet-site\.awk/.test(script) && /grep -qi 'no-cache'/.test(script))

  // The marketing site's mirror: its own server block, the same rewrite, from
  // site/_headers, under its own map variable (two site files in one nginx
  // must not both define $kailah_html_cache).
  const siteScript = read('deploy/site-redeploy.sh')
  const sconv = /awk '\n([\s\S]*?)\n' site\/_headers > "\$HEADERS_FILE"/.exec(siteScript)
  check('C10 the site deploy script builds its add_header lines from site/_headers, ships the same rewrite under the site\'s own cache variable, and checks the page for no-cache',
    sconv !== null && /scp [^\n]*deploy\/nginx-site\.awk/.test(siteScript) && /-v var=\$VAR/.test(siteScript) &&
      /^VAR=kailah_site_html_cache/m.test(siteScript) && /grep -qi 'no-cache'/.test(siteScript))
  const siteHeaders = headersFile('site/_headers')
  check('C11 site/_headers carries the same seven header names as the wallet\'s, with the site\'s own default-src \'none\' policy',
    siteHeaders.map(([n]) => n).sort().join() === headers.map(([n]) => n).sort().join() &&
      /^default-src 'none'; script-src 'self'/.test(siteHeaders.find(([n]) => n === 'Content-Security-Policy')?.[1] ?? ''),
    siteHeaders.map(([n]) => n).join(', '))
  const shdrs = execFileSync('awk', [sconv[1], 'site/_headers'], { encoding: 'utf8' }).replace(/\n$/, '')
  const smanaged = shdrs.split('\n').map((l) => /add_header ([A-Za-z-]+) /.exec(l)[1]).join(' ')
  const sdir = mkdtempSync(join(tmpdir(), 'kailah-nginx-site-'))
  writeFileSync(join(sdir, 'headers.conf'), shdrs + '\n')
  writeFileSync(join(sdir, 'gzip.conf'), '    # kailah-gzip: managed by deploy/site-redeploy.sh\n    gzip on;\n')
  const tpl = read('deploy/nginx-site-marketing.conf').replace(/@SITE_HOST@/g, 'site.example').replace(/@ROOT@/g, '/var/www/site')
  const srewrite = (conf, extra = ['-v', 'nolog=1']) => {
    const f = join(sdir, 'site.conf')
    writeFileSync(f, conf)
    return spawnSync('awk', ['-v', `hdrsfile=${join(sdir, 'headers.conf')}`, '-v', `gzfile=${join(sdir, 'gzip.conf')}`, '-v', `managed=${smanaged}`, '-v', 'var=kailah_site_html_cache', ...extra, '-f', 'deploy/nginx-site.awk', f], { encoding: 'utf8' })
  }
  const sonce = srewrite(tpl)
  const sout = sonce.stdout
  const slines = sout.split('\n')
  const scount = (re) => slines.filter((l) => re.test(l)).length
  const sblocks = 1 + scount(/^\s*location\s/)
  check('C12 the site\'s template rewrites cleanly: the map names the site\'s own variable (the wallet\'s appears nowhere), every site header at its _headers value is in the server block and in all three locations, HTML gets no-cache, and an unknown path is a 404, never index.html',
    sonce.status === 0 && slines[0] === 'map $sent_http_content_type $kailah_site_html_cache { ~^text/html "no-cache"; default ""; } # kailah-html-cache' &&
      !/\$kailah_html_cache\b/.test(sout) && sblocks === 4 &&
      siteHeaders.every(([n, v]) => scount(new RegExp(`^\\s+add_header ${n} "${v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}" always;$`)) === sblocks) &&
      scount(/add_header Cache-Control \$kailah_site_html_cache always; # kailah-html-cache$/) === sblocks &&
      /try_files \$uri \$uri\/ =404;/.test(sout) && !/\/index\.html;/.test(sout),
    sonce.stderr.trim() || `${sblocks} blocks`)
  const stwice = srewrite(sout)
  check('C13 a second run of the site file changes nothing, and without var the rewrite still names the wallet\'s variable',
    stwice.status === 0 && stwice.stdout === sout && out.includes('$kailah_html_cache ') && !out.includes('kailah_site_html_cache'))
  // The archive's raw entries, parsed here: macOS tar -t merges its ._* entries
  // back into the file they belong to, so a listing could never show them.
  const star = /^((?:COPYFILE_DISABLE=1 )?tar -C site [^|\n]*-cf - \.) \|/m.exec(siteScript)
  const sraw = star ? spawnSync('bash', ['-c', star[1]], { maxBuffer: 1 << 27 }).stdout : Buffer.alloc(0)
  const smembers = []
  for (let off = 0; off + 512 <= sraw.length; ) {
    const h = sraw.subarray(off, off + 512)
    if (h.every((b) => b === 0)) break
    const field = (from, to) => h.toString('latin1', from, to).replace(/\0[\s\S]*$/, '')
    if (!['x', 'g'].includes(String.fromCharCode(h[156]))) smembers.push(field(0, 100))
    off += 512 + Math.ceil(parseInt(field(124, 136).trim() || '0', 8) / 512) * 512
  }
  const sjunk = smembers.filter((m) => /(^|\/)(\._|\.DS_Store$)/.test(m))
  check('C14 the site deploy\'s archive holds the site\'s files only: no ._* entries from macOS tar (nginx would serve them), neither _headers nor README.md, and the script compares the whole webroot with site/ afterwards',
    /^COPYFILE_DISABLE=1 tar -C site /m.test(siteScript) && smembers.includes('./index.html') && smembers.includes('./img/og.jpg') &&
      sjunk.length === 0 && !smembers.includes('./_headers') && !smembers.includes('./README.md') &&
      /\[ "\$WANT_TREE" = "\$GOT_TREE" \]/.test(siteScript),
    `${smembers.length} entries, ${sjunk.length} of them metadata`)
  check('C15 the wallet deploy\'s archive leaves out macOS metadata too (COPYFILE_DISABLE on its tar): nginx would serve those ._* entries, and verify:live only fetches dist/\'s own files',
    /^COPYFILE_DISABLE=1 tar -C dist -cf - \. \|/m.test(read('deploy/vps-redeploy.sh')))
  // The live file's shape: certbot's TLS lines and redirect block, and the log
  // line the mirror had when it first went live.
  const certbotShape = tpl.replace('access_log off;', 'access_log /var/log/nginx/site.access.log;').replace(/\n\s*listen 80;\n\}\s*$/,
    '\n    listen 443 ssl; # managed by Certbot\n    ssl_certificate /etc/letsencrypt/live/site.example/fullchain.pem; # managed by Certbot\n}\n' +
    'server {\n    if ($host = site.example) {\n        return 301 https://$host$request_uri;\n    } # managed by Certbot\n\n    server_name site.example;\n    listen 80;\n    return 404; # managed by Certbot\n}\n')
  const nolog = srewrite(certbotShape)
  const noLogBlocks = nolog.stdout.split(/^server \{$/m).slice(1)
  const keptLog = srewrite(certbotShape, []).stdout
  check('C16 the site keeps no access log: after the rewrite every server block, certbot\'s redirect too, has "access_log off;" and no other log line, a second run changes nothing, and the deploy passes nolog and proves it live; without nolog, as the wallet\'s deploy runs it, the rewrite leaves log lines alone',
    nolog.status === 0 && noLogBlocks.length === 2 && /listen 80;/.test(noLogBlocks[1]) && /return 301/.test(noLogBlocks[1]) &&
      noLogBlocks.every((b) => /^\s*access_log off;$/m.test(b) && b.match(/^\s*access_log\s/gm).length === 1) &&
      srewrite(nolog.stdout).stdout === nolog.stdout &&
      /-v var=\$VAR -v nolog=1 /.test(siteScript) && /grep -ls -- '\$MARK' \/var\/log\/nginx\/\*\.log/.test(siteScript) &&
      !/nolog/.test(read('deploy/vps-redeploy.sh')) &&
      keptLog.includes('access_log /var/log/nginx/site.access.log;') && !keptLog.includes('access_log off;'),
    nolog.stderr.trim() || `${noLogBlocks.length} server blocks`)
  rmSync(sdir, { recursive: true, force: true })
}

console.log('--- D. the live check ---')
{
  const live = read('scripts/verify-live.mjs')
  check('D1 verify:live fails a page a browser may reuse (no no-cache or max-age=0)',
    /path === '' \|\| path\.endsWith\('\.html'\)/.test(live) && /no-cache\|max-age=0/.test(live))
}

console.log('--- E. the health check ---')
{
  const { CHAINS } = await import('../src/lib/networks.ts')
  const { EVM_CHAINS } = await import('../src/lib/evm.ts')
  const { SOL_CHAINS } = await import('../src/lib/sol.ts')
  const { TRON_CHAINS, tronAddressToHex } = await import('../src/lib/tron.ts')
  const { XSWAP_SERVERS } = await import('../src/lib/xswapcfg.ts')
  const { servicesFor, classifyAnswer, classifyNoAnswer, preflightProblem, markLagging, markHistory, markNotes, verdictOf, probeService, MIN_HISTORY_HOURS, WALLET_ORIGINS } = await import('./health-probes.mjs')
  const { sochainTxid } = await import('../src/lib/sochain.ts')
  const services = servicesFor({ CHAINS, EVM_CHAINS, SOL_CHAINS, TRON_CHAINS, tronAddressToHex, XSWAP_SERVERS, sochainTxid })
  const probed = new Set(services.map((s) => `https://${s.host}`))
  const unprobed = [...connect].filter((h) => !probed.has(h))
  const extra = [...probed].filter((h) => !connect.has(h))
  check('E1 it probes every host in connect-src and nothing else, so a new service can\'t go unwatched',
    unprobed.length === 0 && extra.length === 0, [...unprobed, ...extra].join(', ') || `${probed.size} hosts, ${services.length} services`)
  const rpcCount = Object.values(EVM_CHAINS).reduce((n, c) => n + c.rpcs.length, 0) + Object.values(SOL_CHAINS).reduce((n, c) => n + c.rpcs.length, 0)
  check('E1b every RPC of every chain gets its own probe, with a browser permission check', services.filter((s) => s.role === 'node' && s.preflight === true).length === rpcCount + Object.keys(TRON_CHAINS).length)
  check('E1c it runs from the three places the wallet runs', WALLET_ORIGINS.length === 3 && WALLET_ORIGINS[0].endsWith('netlify.app') && WALLET_ORIGINS[1].startsWith('https://wallet.') && WALLET_ORIGINS[2].startsWith('chrome-extension://'))

  const origin = WALLET_ORIGINS[0]
  const answer = (call, text, over = {}) =>
    classifyAnswer({ status: 200, text, acao: '*', cfMitigated: false, origin, verdict: over.status && over.status !== 200 ? true : call.check(text, {}), ...over })
  const rpc = (error, result) => JSON.stringify({ jsonrpc: '2.0', id: 1, ...(error ? { error: { code: -32000, message: error } } : { result }) })
  const eth = services.find((s) => s.host === 'ethereum-rpc.publicnode.com')
  const call = (label) => eth.calls.find((c) => c.label === label)
  // cloudflare-eth.com's real answers, 2026-10-30
  const cf = [answer(call('latest block'), rpc('Cannot fulfill request')), answer(call('balance'), rpc('Internal error')), answer(call('token balance'), rpc('Internal error')), answer(call('takes transactions'), rpc('Cannot fulfill request'))]
  check('E2 a server that can only say which network it is fails: "Cannot fulfill request", "Internal error"',
    cf.every((r) => r.state === 'broken') && /Cannot fulfill/.test(cf[0].detail) && /can't take transactions/.test(cf[3].detail), cf.map((r) => r.detail).join(' | '))
  const good = [answer(call('latest block'), rpc(null, '0x1916770')), answer(call('balance'), rpc(null, '0x2')), answer(call('fee data'), rpc(null, { number: '0x1' })), answer(call('takes transactions'), rpc('reading transaction object failed - rawTx: 0x00')), answer(call('takes transactions'), rpc('failed to decode signed transaction')), answer(call('takes transactions'), rpc('input too short'))]
  check('E2b a working server passes, and refusing an undecodable transaction, in any node\'s words, is what working looks like',
    good.every((r) => r.state === 'ok'), good.map((r) => r.state + r.detail).join())
  check('E2c a server that accepts an undecodable transaction fails', answer(call('takes transactions'), rpc(null, '0xabc')).state === 'broken')
  // mempool.emzy.de's real testnet4 behaviour: tips fine, address lookups 404
  const tn = services.find((s) => s.chainId === 'btc-testnet' && s.calls[0].url.includes('mempool.space'))
  const addr = tn.calls.find((c) => c.label === 'address')
  check('E3 a backup that answers tips but 404s address lookups fails', answer(addr, '<html>404 Not Found</html>', { status: 404 }).state === 'broken')
  check('E3b a rate limit is "busy", as a 429 or in JSON-RPC words: nothing to conclude',
    answer(addr, 'Too Many Requests', { status: 429 }).state === 'busy' && answer(call('balance'), rpc('rate limit exceeded')).state === 'busy')
  check('E3c a bot check says it can\'t tell, a server error is "down", and so is no answer',
    answer(addr, '<title>Just a moment...</title>', { status: 403 }).state === 'bot-check' && answer(addr, 'x', { status: 403, cfMitigated: true }).state === 'bot-check' &&
      answer(addr, 'Bad gateway', { status: 502 }).state === 'down' && classifyNoAnswer(Object.assign(new Error('x'), { name: 'TimeoutError' })).state === 'down' && classifyNoAnswer(new TypeError('fetch failed')).state === 'down')
  check('E3d a 403 that isn\'t a bot check fails: Solana\'s own server refuses browser origins that way', answer(addr, 'Access forbidden', { status: 403 }).state === 'broken')
  check('E3e an answer a browser may not read fails', answer(call('balance'), rpc(null, '0x2'), { acao: null }).state === 'broken' && answer(call('balance'), rpc(null, '0x2'), { acao: 'https://other.example' }).state === 'broken' && answer(call('balance'), rpc(null, '0x2'), { acao: origin }).state === 'ok')
  check('E4 browser permission: an echoed origin or * passes; another origin, a refusal or no JSON allowed fails; a rate limit says nothing',
    preflightProblem({ status: 204, acao: origin, acah: 'content-type', origin }) === null && preflightProblem({ status: 204, acao: '*', acah: '*', origin }) === null &&
      preflightProblem({ status: 204, acao: 'https://other.example', acah: 'content-type', origin }) !== null && preflightProblem({ status: 404, acao: null, acah: null, origin }) !== null &&
      preflightProblem({ status: 204, acao: '*', acah: 'authorization', origin }) !== null && preflightProblem({ status: 429, acao: null, acah: null, origin }) === null)

  const svc = (over) => ({ network: 'Litecoin', chainId: 'ltc', role: 'data', name: 'x', state: 'ok', detail: '', ms: 100, ...over })
  const lag = markLagging([svc({ name: 'litecoinspace.org', height: 100 }), svc({ name: 'bitcore', height: 114 })])
  check('E5 a service 14 blocks behind on Litecoin is flagged (litecoinspace, 2026-10-27), the leader isn\'t',
    lag[0].state === 'lagging' && /14 blocks behind bitcore/.test(lag[0].detail) && lag[1].state === 'ok')
  check('E5b a few blocks behind isn\'t', markLagging([svc({ height: 100 }), svc({ height: 103 })])[0].state === 'ok')
  const v = (...r) => verdictOf(r)
  check('E6 a broken service fails the check; a job with nothing answering fails it; one down beside one working passes with a note',
    v(svc({}), svc({ state: 'broken', detail: 'x' })).exitCode === 1 && v(svc({ state: 'down', detail: 'x' }), svc({ state: 'down', detail: 'x' })).exitCode === 1 &&
      v(svc({}), svc({ state: 'down', detail: 'x' })).exitCode === 0 && v(svc({}), svc({ state: 'down', detail: 'x' })).warns.length === 1)
  check('E6b busy, a bot check, lagging and slow are notes, never a failure',
    v(svc({ state: 'busy', detail: 'x' }), svc({ state: 'bot-check', detail: 'x' }), svc({ state: 'lagging', detail: 'x' }), svc({ state: 'slow' })).exitCode === 0)
  // History depth (2026-11-18: Solana's keyless servers prune after hours to days)
  const solNodes = services.filter((s) => s.chainId === 'sol' && s.role === 'node')
  const depth = (first, slot) => {
    const ctx = {}
    const calls = solNodes[0].calls
    const a = calls.find((c) => c.label === 'oldest block kept').check(first, ctx)
    const b = calls.find((c) => c.label === 'newest block').check(slot, ctx)
    return { ok: a === true && b === true, hours: ctx.historyHours }
  }
  const d1 = depth(rpc(null, 1_000_000), rpc(null, 1_000_000 + 9_000 * 30))
  const d2 = depth(rpc('Method not found'), rpc(null, 5))
  const d3 = depth('<html>busy</html>', rpc(null, 5))
  check('E8 every Solana server is asked how far back it goes: 270,000 slots are 30 hours',
    solNodes.length === SOL_CHAINS.sol.rpcs.length && solNodes.every((s) => s.calls.some((c) => c.label === 'oldest block kept') && s.calls.some((c) => c.label === 'newest block')) &&
      d1.ok && Math.abs(d1.hours - 30) < 0.01, JSON.stringify(d1))
  check('E8b a server that won\'t say isn\'t failed for it: its depth is just unknown', d2.ok && d2.hours === undefined && d3.ok && d3.hours === undefined)
  const node = (over) => ({ network: 'Solana', chainId: 'sol', role: 'node', name: 'x', state: 'ok', detail: '', ms: 100, ...over })
  const one = v(node({ name: 'a', historyHours: 67 }), node({ name: 'b', historyHours: 8.5 }))
  const none = v(node({ name: 'a', historyHours: 20 }), node({ name: 'b', historyHours: 8.5 }))
  check('E8c one server keeping a day is enough: the short one is a note (the 2026-11-18 state)',
    MIN_HISTORY_HOURS.sol === 24 && one.exitCode === 0 && one.warns.length === 1 && /b keeps only about 9 hours/.test(one.warns[0]), one.warns.join(' | '))
  check('E8d no server keeping a day fails the check, and says what that costs',
    none.exitCode === 1 && /no server keeps 24 hours/.test(none.fails[0]) && /late retry/.test(none.fails[0]), none.fails.join(' | '))
  check('E8e a server that is down or unmeasured decides nothing; another chain is never held to it',
    v(node({ name: 'a', historyHours: 67 }), node({ name: 'b', state: 'down', detail: 'x', historyHours: 1 })).exitCode === 0 &&
      v(node({ name: 'a' }), node({ name: 'b' })).exitCode === 0 && v(node({ chainId: 'sol-devnet', network: 'Solana devnet', historyHours: 1 })).exitCode === 0)
  const shown = markHistory([node({ historyHours: 67.2 }), node({ historyHours: 8.5 }), node({ state: 'broken', detail: 'x', historyHours: 5 })])
  check('E8f a working server\'s line says how much it keeps', shown[0].detail === 'keeps about 2.8 days of history' && shown[1].detail === 'keeps about 9 hours of history' && shown[2].detail === 'x')

  // The swap network (2026-12-08): two servers, and the wallet needs both.
  // Vault keys and addresses below are made up; the probe checks no format.
  // The settings lists, the last-block answer and the fee name's records are
  // the recorded ones (scripts/fixtures/thorchain-answers.json), whose
  // addresses are made up too.
  const { payoutsPaused, checkFeeName } = await import('../src/lib/xswap.ts')
  const { XSWAP_NAME, XSWAP_NAME_MARGIN_BLOCKS, xswapFee } = await import('../src/lib/xswapcfg.ts')
  const { SWAP_BLOCK_HEADER, NAME_WARN_DAYS } = await import('./health-probes.mjs')
  const recorded = JSON.parse(read('scripts/fixtures/thorchain-answers.json'))
  const swapServers = services.filter((s) => s.network === 'Swap network')
  const SWAP_CALLS = 'inbound addresses,vault list,pools,settings,block height,addresses at a named block,a quote,swap progress'
  const HEIGHT = recorded.lastblock[0].thorchain
  const urlOf = (c, ctx = { height: HEIGHT }) => (typeof c.url === 'function' ? c.url(ctx) : c.url)
  const labelled = (s, label) => s.calls.find((c) => c.label === label)
  check('E9 each of the swap network\'s servers gets its own probe, in a job apart from Jupiter\'s: the calls a swap needs, as plain GETs under that server\'s base with no headers of their own (so a browser sends no preflight), a Dogecoin to Bitcoin quote to the public test address for a swap in one piece, as the wallet asks, and the progress of an id of 64 zeros',
    swapServers.length === 2 && swapServers.length === XSWAP_SERVERS.length &&
      swapServers.every((s, i) => s.host === new URL(XSWAP_SERVERS[i].base).host && s.role === 'swaps' && s.chainId === null && s.preflight !== true && s.allNeeded === true &&
        s.calls.filter((c) => c.label !== 'fee name').map((c) => c.label).join() === SWAP_CALLS &&
        s.calls.every((c) => c.init === undefined && urlOf(c).startsWith(`${XSWAP_SERVERS[i].base}/thorchain/`)) && typeof s.calls[0].url === 'string' &&
        /\/quote\/swap\?from_asset=DOGE\.DOGE&to_asset=BTC\.BTC&amount=[1-9]\d*&destination=bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu&streaming_interval=1&streaming_quantity=1$/.test(labelled(s, 'a quote').url) &&
        labelled(s, 'swap progress').url.endsWith(`/thorchain/tx/status/${'0'.repeat(64)}`)) &&
      services.filter((s) => s.allNeeded === true).length === 2 && services.filter((s) => s.network === 'Swaps').map((s) => s.host).join() === 'api.jup.ag',
    swapServers.map((s) => s.host).join(', '))
  const scall = (label) => labelled(swapServers[0], label)
  const told = (label, body, ctx = {}, heard) => {
    const verdict = scall(label).check(typeof body === 'string' ? body : JSON.stringify(body), ctx, heard)
    return { verdict, ctx, notes: (ctx.notes ?? []).join('; ') }
  }
  const inbound = (over = {}) =>
    ['BCH', 'BTC', 'DOGE', 'ETH', 'LTC'].map((chain) => ({ chain, pub_key: 'thorpub1madeupkey', address: `made-up-${chain}`, halted: false, global_trading_paused: false, chain_trading_paused: false, ...over[chain] }))
  const vaults = [{ status: 'InactiveVault', pub_key: 'k0' }, { status: 'ActiveVault', pub_key: 'k2' }, { status: 'ActiveVault', pub_key: 'k1' }]
  const pools = (over = {}) => ['BTC.BTC', 'DOGE.DOGE', 'ETH.ETH', 'LTC.LTC'].map((asset) => ({ asset, status: 'Available', trading_halted: false, ...over[asset] }))
  const quoteOk = { expected_amount_out: '406578', fees: { asset: 'BTC.BTC', affiliate: '0', outbound: '989', liquidity: '205', total: '1194' }, expiry: 1796770884 }
  const unseen = { stages: { inbound_observed: { started: false, final_count: 0, completed: false } } }
  const NAMED = HEIGHT - 10
  const atNamed = (body, block, height = HEIGHT) => told('addresses at a named block', body, { height }, block === undefined ? undefined : { block })
  const working = [
    told('inbound addresses', inbound()), told('vault list', vaults), told('pools', pools()), told('settings', recorded.mimir.liquify), told('settings', recorded.mimir.keplr),
    told('block height', recorded.lastblock), atNamed(inbound(), String(NAMED)), told('a quote', quoteOk), told('swap progress', unseen),
  ]
  check('E9b a working swap server passes every call with nothing to note, the recorded settings of both servers among them, and its active vault keys are kept, sorted, for comparing with the other server\'s',
    working.every((g) => g.verdict === true && g.notes === '') && working[1].ctx.vaultKeys.join() === 'k1,k2' && working[5].ctx.height === HEIGHT, working.map((g) => `${g.verdict}${g.notes}`).join())
  const refusedBody = { code: 3, message: 'not found', details: [] }
  const bad = [
    told('inbound addresses', inbound().filter((r) => r.chain !== 'LTC')), told('inbound addresses', inbound({ DOGE: { address: '' } })), told('inbound addresses', refusedBody), told('inbound addresses', '<html>busy</html>'),
    told('vault list', vaults.filter((x) => x.status !== 'ActiveVault')), told('vault list', refusedBody),
    told('pools', pools().filter((p) => p.asset !== 'DOGE.DOGE')), told('pools', refusedBody),
    told('a quote', {}), told('a quote', { ...quoteOk, expected_amount_out: '0' }), told('a quote', { expected_amount_out: '406578' }),
    told('swap progress', {}), told('swap progress', refusedBody),
  ]
  check('E9c ...and one that can\'t do a swap\'s work fails in words: no Litecoin or Dogecoin address to send to, no active vault, no Dogecoin pool, no quote, no progress answer, or something that isn\'t a list at all',
    bad.every((b) => typeof b.verdict === 'string') && /no Litecoin address/.test(bad[0].verdict) && /no Dogecoin address/.test(bad[1].verdict) && /no active vault/.test(bad[4].verdict) &&
      /no Dogecoin pool/.test(bad[6].verdict) && /no quote/.test(bad[8].verdict) && /no progress answer/.test(bad[11].verdict) &&
      bad.every((b) => answer(scall('a quote'), 'x', { verdict: b.verdict }).state === 'broken'),
    bad.map((b) => b.verdict).join(' | '))
  // "trading is halted" is the network's own answer for a pair it has stopped:
  // HTTP 400, recorded 2026-12-08 for Bitcoin to USDC on Base
  const halted400 = '{"code":3,"message":"failed to simulate swap: failed to simulate handler: trading is halted, can\'t process swap: invalid request","details":[]}'
  const refusedQuote = (text, over = {}) => classifyAnswer({ status: 400, text, acao: '*', cfMitigated: false, origin, verdict: true, refusal: scall('a quote').refusal(text, {}), ...over })
  const haltedPair = refusedQuote(halted400)
  check('E9d a pair the swap network has halted is a note, not a failure: its HTTP 400 "trading is halted" reads as a working server with a note; any other refusal of a quote still fails, and so does the same answer when a browser may not read it; a rate limit and a server error read as before; no other call expects a refusal',
    haltedPair.state === 'ok' && /halted Dogecoin to Bitcoin swaps/.test(haltedPair.note) &&
      refusedQuote('{"code":3,"message":"bad destination address: made-up: invalid request","details":[]}').state === 'broken' &&
      refusedQuote('{"code":3,"message":"amount less than dust threshold: invalid request","details":[]}').state === 'broken' &&
      refusedQuote(halted400, { acao: null }).state === 'broken' && refusedQuote(halted400, { status: 429 }).state === 'busy' && refusedQuote(halted400, { status: 503 }).state === 'down' &&
      classifyAnswer({ status: 400, text: halted400, acao: '*', cfMitigated: false, origin, verdict: true }).state === 'broken' &&
      classifyAnswer({ status: 200, text: '{}', acao: '*', cfMitigated: false, origin, verdict: 'no quote: {}', refusal: 'a note' }).state === 'broken' &&
      swapServers.every((s) => s.calls.filter((c) => c.refusal !== undefined && c.label !== 'fee name').map((c) => c.label).join() === 'a quote') && services.filter((s) => s.network !== 'Swap network').every((s) => s.calls.every((c) => c.refusal === undefined)),
    `${haltedPair.state}: ${haltedPair.note}`)

  // The runner's probe of one service (health-probes.mjs probeService), run
  // here with the runner's ask, get and sleep replaced. `answer(call, ctx,
  // asked)` stands for the runner's ask: what classifyAnswer made of the
  // answer (null: ok, in 10 ms), writing into ctx as the call's check would;
  // `reply(url, origin, got)` for the permission check's fetch (null: a 200
  // any origin may read).
  const probeRun = async (service, answer = () => null, reply = () => null) => {
    const asked = []
    const got = []
    const slept = []
    const ask = async (call, ctx) => {
      asked.push(call.label)
      return { state: 'ok', detail: '', ms: 10, ...(answer(call, ctx, asked) ?? {}) }
    }
    const get = async (url, init = {}) => {
      const from = init.headers?.Origin ?? null
      got.push(`${init.method ?? 'GET'} ${url} ${from}`)
      const forced = reply(url, from, got)
      if (forced instanceof Error) throw forced
      return forced ?? new Response('{}', { status: 200, headers: { 'access-control-allow-origin': '*' } })
    }
    const line = await probeService(service, { ask, get, sleep: async (ms) => void slept.push(ms), retryMs: 1, slowMs: 6_000 })
    return { line, asked, got, slept }
  }
  /** The block height call's check, as a working server's answer leaves it. */
  const heightAt = (call, ctx) => {
    if (call.label === 'block height') ctx.height = HEIGHT
    return null
  }

  // A server whose own copy of the chain is behind refuses in the network's
  // form: HTTP 400, code 3 (the wallet's STALE_SERVER). The wallet reads that
  // as no answer and asks the other server (xswap.ts getOne), so this check
  // reads it as a server that gave no usable answer, never as one that can't
  // do the job (review 2026-12-09, checks-1).
  const { STALE_SERVER } = await import('./health-probes.mjs')
  const walletStale = /^const STALE_SERVER = (\/.+\/[a-z]*)$/m.exec(read('src/lib/xswap.ts'))?.[1] ?? null
  const stale400 = '{"code":3,"message":"refusing quote on node with stale state: invalid request","details":[]}'
  const staleSim = '{"code":3,"message":"failed to simulate swap: refusing quote on node with stale state: invalid request","details":[]}'
  const behind = (status) => `its copy of the chain is behind (HTTP ${status})`
  // the runner's own reading of the quote's answer, from WALLET_ORIGINS[0], with the arguments its ask passes (E9h, E9j2)
  const asRunnerReads = (text, over = {}) => classifyAnswer({ status: 400, text, acao: '*', cfMitigated: false, origin, verdict: true, refusal: scall('a quote').refusal(text, {}), ...over })
  const staleReads = [asRunnerReads(stale400), asRunnerReads(staleSim), asRunnerReads(stale400, { acao: null }), asRunnerReads(stale400, { status: 404 }), asRunnerReads(stale400, { status: 403 })]
  const notTheNetworks = [
    asRunnerReads('refusing quote on node with stale state: invalid request'), asRunnerReads('{"code":"3","message":"refusing quote on node with stale state"}'),
    asRunnerReads('[{"code":3,"message":"refusing quote on node with stale state"}]'), asRunnerReads('{"code":3,"error":"refusing quote on node with stale state"}'),
  ]
  const staleQuote = (times) => (call, ctx, asked) =>
    call.label === 'a quote' && asked.filter((l) => l === 'a quote').length <= times ? asRunnerReads(stale400) : heightAt(call, ctx)
  const staleProbe = await probeRun(swapServers[0], staleQuote(2))
  const staleOnce = await probeRun(swapServers[0], staleQuote(1))
  const staleVerdict = v({ ...staleProbe.line }, { network: 'Swap network', chainId: null, role: 'swaps', name: 'b', state: 'ok', detail: '', ms: 100, allNeeded: true })
  check('E9d2 a swap server saying its own copy of the chain is behind (HTTP 400, code 3, "refusing quote on node with stale state…") gave no usable answer, as the wallet reads it: "down", never "broken", in the network\'s form only, whatever the 4xx and whether a browser may read it, by the wallet\'s own words (xswap.ts STALE_SERVER); the runner\'s probe asks it twice and, still behind, gives that server the line of one that gave no usable answer, with no permission check after it; behind once and then answering, the probe goes on',
    walletStale !== null && walletStale === String(STALE_SERVER) &&
      staleReads.every((a, i) => a.state === 'down' && a.detail === behind([400, 400, 400, 404, 403][i])) &&
      notTheNetworks.every((a) => a.state === 'broken') && asRunnerReads(stale400, { status: 429 }).state === 'busy' &&
      asRunnerReads(stale400, { status: 503 }).detail === 'server error (HTTP 503)' && halted400 !== stale400 && haltedPair.state === 'ok' &&
      staleProbe.line.state === 'down' && staleProbe.line.detail === `a quote: ${behind(400)}` && staleProbe.asked.filter((l) => l === 'a quote').length === 2 &&
      staleProbe.got.length === 0 && staleVerdict.exitCode === 1 && staleVerdict.fails.length === 1 && /gave no usable answer here\. Until both answer/.test(staleVerdict.fails[0]) &&
      !staleVerdict.fails.some((f) => /can't do the job/.test(f)) &&
      staleOnce.line.state === 'ok' && staleOnce.asked.filter((l) => l === 'a quote').length === 2 && staleOnce.got.length === 16,
    `xswap.ts STALE_SERVER ${walletStale ?? 'nowhere'}, health-probes ${STALE_SERVER} | ${staleReads.map((a) => `${a.state}: ${a.detail}`).join(' | ')} | ${staleProbe.line.state}: ${staleProbe.line.detail}`)
  const stopped = [
    told('inbound addresses', inbound({ DOGE: { halted: true } })), told('inbound addresses', inbound({ BTC: { chain_trading_paused: true } })), told('inbound addresses', inbound({ LTC: { global_trading_paused: true } })),
    told('pools', pools({ 'LTC.LTC': { trading_halted: true } })), told('pools', pools({ 'BTC.BTC': { status: 'Staged' } })),
    // other coins' halts are not this probe's business (Ethereum's ran for days in December 2026)
    told('inbound addresses', inbound({ ETH: { halted: true, chain_trading_paused: true } })), told('pools', pools({ 'ETH.ETH': { trading_halted: true } })),
  ]
  check('E9e a coin the network has stopped (halted, or trading paused, or its pool not trading) is a note on a server that still passes, for Bitcoin, Dogecoin and Litecoin only',
    stopped.every((x) => x.verdict === true) && /stopped Dogecoin swaps/.test(stopped[0].notes) && /stopped Bitcoin swaps/.test(stopped[1].notes) && /stopped Litecoin swaps/.test(stopped[2].notes) &&
      /Litecoin pool isn't trading/.test(stopped[3].notes) && /Bitcoin pool isn't trading/.test(stopped[4].notes) && stopped[5].notes === '' && stopped[6].notes === '',
    stopped.map((x) => x.notes).join(' | '))
  const sws = (over) => ({ network: 'Swap network', chainId: null, role: 'swaps', name: 'a', state: 'ok', detail: '', ms: 100, allNeeded: true, ...over })
  const bothWork = v(sws({ name: 'a', vaultKeys: ['k1', 'k2'] }), sws({ name: 'b', vaultKeys: ['k1', 'k2'] }))
  const oneSilent = v(sws({ name: 'a' }), sws({ name: 'b', state: 'down', detail: 'x' }))
  const oneBroken = v(sws({ name: 'a' }), sws({ name: 'b', state: 'broken', detail: 'x' }))
  const bothSilent = v(sws({ name: 'a', state: 'down', detail: 'x' }), sws({ name: 'b', state: 'down', detail: 'x' }))
  const oneBusy = v(sws({ name: 'a' }), sws({ name: 'b', state: 'busy', detail: 'x' }))
  const oneBotChecked = v(sws({ name: 'a', state: 'bot-check', detail: 'x' }), sws({ name: 'b' }))
  const neitherProven = v(sws({ name: 'a', state: 'busy', detail: 'x' }), sws({ name: 'b', state: 'bot-check', detail: 'x' }))
  const silentBesideBusy = v(sws({ name: 'a', state: 'busy', detail: 'x' }), sws({ name: 'b', state: 'down', detail: 'x' }))
  const silentBesideBroken = v(sws({ name: 'a', state: 'broken', detail: 'x' }), sws({ name: 'b', state: 'down', detail: 'x' }))
  check('E9f the swap network is the one job that needs every server (the wallet refuses every swap unless both answer and agree): one of the two giving no usable answer fails it and says which, where another job passes with a note (E6), and that server keeps its own note; one that is busy (429) or behind a bot check is a note and passes, as for every other service, even when that is both of them; a broken one fails once, on its own line; a silent one is named alone beside a busy one, and adds its line beside a broken one; slow still counts as working, and one server probed alone is judged alone',
    bothWork.exitCode === 0 && bothWork.warns.length === 0 && bothWork.fails.length === 0 &&
      oneSilent.exitCode === 1 && oneSilent.fails.length === 1 && /^Swap network: swaps: the wallet needs every one of these servers before it swaps, and b gave no usable answer here\. Until both answer, every swap is refused\.$/.test(oneSilent.fails[0]) &&
      oneSilent.warns.length === 1 && /^Swap network: b gave no usable answer here: x\. Try again later/.test(oneSilent.warns[0]) &&
      oneBusy.exitCode === 0 && oneBusy.fails.length === 0 && oneBusy.warns.join() === 'Swap network: b is refusing this machine for now: x.' &&
      oneBotChecked.exitCode === 0 && oneBotChecked.fails.length === 0 && oneBotChecked.warns.length === 1 && /^Swap network: a: a bot check turned this script away/.test(oneBotChecked.warns[0]) &&
      neitherProven.exitCode === 0 && neitherProven.fails.length === 0 && neitherProven.warns.length === 2 &&
      silentBesideBusy.exitCode === 1 && silentBesideBusy.fails.length === 1 && /swaps, and b gave no usable answer here\./.test(silentBesideBusy.fails[0]) && silentBesideBusy.warns.length === 2 &&
      silentBesideBroken.exitCode === 1 && silentBesideBroken.fails.length === 2 && /a answers but can't do the job/.test(silentBesideBroken.fails[0]) && /swaps, and b gave no usable answer here\./.test(silentBesideBroken.fails[1]) &&
      oneBroken.exitCode === 1 && oneBroken.fails.length === 1 && /b answers but can't do the job/.test(oneBroken.fails[0]) &&
      bothSilent.exitCode === 1 && bothSilent.fails.join() === 'Swap network: swaps: nothing answered.' &&
      v(sws({ name: 'a', state: 'slow', ms: 7000 }), sws({ name: 'b' })).exitCode === 0 && v(sws({ name: 'a' })).exitCode === 0 &&
      // and the rule reaches no other job: Jupiter's, or a chain's data services
      v(sws({ name: 'a' }), sws({ name: 'b' }), svc({ network: 'Swaps', role: 'swaps', state: 'busy', detail: 'x' }), svc({}), svc({ state: 'down', detail: 'x' })).exitCode === 0,
    oneSilent.fails.join(' | '))
  const differ = v(sws({ name: 'a', vaultKeys: ['k1', 'k2'] }), sws({ name: 'b', vaultKeys: ['k1', 'k3'] }))
  const saysHalted = v(sws({ name: 'a', notes: ['the network has halted Dogecoin to Bitcoin swaps for now'] }), sws({ name: 'b' }))
  check('E9g what the network itself is doing is reported and passes: two servers listing different active vaults get one note that says what it costs, a halted coin or pair gets one from the server that said so, and a server\'s line in the report shows its notes; a vault list that wasn\'t read compares with nothing',
    differ.exitCode === 0 && differ.warns.length === 1 && /^Swap network: swaps: a and b list different active vaults\. The wallet pays only a vault that every server lists/.test(differ.warns[0]) &&
      saysHalted.exitCode === 0 && saysHalted.warns.join() === 'Swap network: a says the network has halted Dogecoin to Bitcoin swaps for now.' &&
      markNotes([sws({ notes: ['n1', 'n2'] }), sws({ state: 'broken', detail: 'x', notes: ['n1'] }), sws({})]).map((r) => r.detail).join('|') === 'n1; n2|x|' &&
      v(sws({ name: 'a', vaultKeys: ['k1'] }), sws({ name: 'b' })).warns.length === 0 && v(sws({ name: 'a', vaultKeys: ['k1'] }), sws({ name: 'b', state: 'down', detail: 'x', vaultKeys: ['k9'] })).warns.length === 1,
    [...differ.warns, ...saysHalted.warns].join(' | '))
  const runner = read('scripts/check-health.mjs')
  const haltNote = 'the network has halted Dogecoin to Bitcoin swaps for now'
  const carried = await probeRun(swapServers[0], (call, ctx) => {
    if (call.label === 'vault list') ctx.vaultKeys = ['k1', 'k2']
    return call.label === 'a quote' || call.label === 'swap progress' ? { note: haltNote } : heightAt(call, ctx)
  })
  const carriedVerdict = v({ ...carried.line }, sws({ name: 'b', vaultKeys: ['k1', 'k2'] }))
  check('E9h the runner takes the swap servers from xswapcfg.ts, hands a refusal to the call that expects one, and carries each server\'s notes (once each) and vault list through to the report and the verdict (its probe run here, health-probes.mjs probeService)',
    /const \{ XSWAP_SERVERS, xswapFee \} = await import\('\.\.\/src\/lib\/xswapcfg\.ts'\)/.test(runner) && /servicesFor\(\{[^}]*\bXSWAP_SERVERS, feeName \}\)/.test(runner) &&
      /refusal: res\.ok \? null : \(call\.refusal\?\.\(text, ctx\) \?\? null\)/.test(runner) &&
      carried.line.state === 'ok' && carried.line.calls === undefined && carried.line.notes?.join('|') === haltNote && carried.line.vaultKeys?.join() === 'k1,k2' &&
      markNotes([{ ...carried.line }])[0].detail === haltNote && carriedVerdict.exitCode === 0 && carriedVerdict.warns.join() === `Swap network: ${swapServers[0].name} says ${haltNote}.` &&
      /markHistory\(results\)\nmarkNotes\(results\)/.test(runner),
    `${carried.line.state}: ${(carried.line.notes ?? []).join('|')} | ${carriedVerdict.warns.join(' | ')}`)

  // The settings (2026-12-08): a pause of payouts is written there and nowhere
  // else. The reading is the probe's own; it is held here to the wallet's
  // (payoutsPaused), on the recorded lists and name by name.
  const COINS = { BTC: 'Bitcoin', DOGE: 'Dogecoin', LTC: 'Litecoin' }
  const base = recorded.mimir.liquify
  const pausedBy = (list) => Object.entries(COINS).filter(([, coin]) => told('settings', list).notes.includes(`the network has paused ${coin} payouts for now`)).map(([chain]) => chain).join()
  const walletSays = (list) => Object.keys(COINS).filter((chain) => payoutsPaused([list], chain)).join()
  const pauseCases = [
    base, recorded.mimir.keplr,
    ...['HALTSIGNING', 'HALTOUTBOUND', ...Object.keys(COINS).flatMap((c) => [`HALTSIGNING${c}`, `HALTOUTBOUND${c}`])].flatMap((name) =>
      [1, 0, -1, 28956940, '1', '0', 'x', '', null, true, false, 0.5, [], {}].map((value) => ({ ...base, [name]: value }))),
    // names one letter off, another chain's, and the network's other halts: none is a pause of these payouts
    { ...base, HALTETHSIGNING: 1, HALTBTCHAIN: 1, HALTBTCCHAIN: 1, HALTBTCTRADING: 1, HALTTRADING: 1, HALTCHAINGLOBAL: 1, HALTSIGNINGETH: 1, HALTSIGNINGBCH: 1, HALTSIGNINGBTCX: 1, XHALTSIGNING: 1, haltsigning: 1, HALTSIGNINGbtc: 1, HALTOUTBOUNDETH: 1 },
  ]
  const pauseOff = pauseCases.filter((list) => pausedBy(list) !== walletSays(list))
  const badSettings = [told('settings', []), told('settings', 'null'), told('settings', '"x"'), told('settings', '<html>busy</html>'), told('settings', {}), told('settings', refusedBody),
    told('settings', { HALTETHSIGNING: 1, HALTBTCHAIN: 0, HALTSIGNINGETH: 1, HALTTRADING: 0, MAXRUNESUPPLY: 35964828596420817 })]
  const pausedList = told('settings', { ...base, HALTSIGNINGDOGE: 28956940 })
  const saysPaused = v(sws({ name: 'a', notes: pausedList.ctx.notes }), sws({ name: 'b' }))
  check('E9i each server is asked for the network\'s settings, and they are read by exactly the names the wallet reads (the probe\'s reading and payoutsPaused agree on the recorded lists, on each name at fourteen values, and on the look-alikes): signing or "outbound" paused for everything or for Bitcoin, Dogecoin or Litecoin is a note on a server that passes; a pause on another chain, and the network\'s other halts, are not this probe\'s business',
    labelled(swapServers[1], 'settings').url === `${XSWAP_SERVERS[1].base}/thorchain/mimir` && pauseCases.length === 2 + 8 * 14 + 1 && pauseOff.length === 0 &&
      pausedBy(base) === '' && pausedBy({ ...base, HALTSIGNING: 1 }) === 'BTC,DOGE,LTC' && pausedBy({ ...base, HALTOUTBOUND: 1 }) === 'BTC,DOGE,LTC' &&
      pausedBy({ ...base, HALTSIGNINGDOGE: 1 }) === 'DOGE' && pausedBy({ ...base, HALTOUTBOUNDLTC: 1 }) === 'LTC' && pausedBy({ ...base, HALTSIGNINGBTC: 'x' }) === 'BTC' &&
      base.HALTSIGNINGETH === 1 && base.HALTTRRONTRADING === 1 && pausedBy(pauseCases[pauseCases.length - 1]) === '' &&
      pausedList.verdict === true && answer(scall('settings'), JSON.stringify({ ...base, HALTSIGNINGDOGE: 28956940 })).state === 'ok' &&
      saysPaused.exitCode === 0 && saysPaused.fails.length === 0 && saysPaused.warns.join() === 'Swap network: a says the network has paused Dogecoin payouts for now.',
    pauseOff.length > 0 ? `the probe and the wallet read ${pauseOff.length} lists differently, first: ${JSON.stringify(pauseOff[0]).slice(0, 200)}` : `${pauseCases.length} lists read alike`)
  check('E9i2 a server whose settings answer is no settings list fails, in words: not an object, an empty one, the network\'s refusal, or a list holding none of the names the wallet reads (a pause of payouts would go unseen)',
    badSettings.every((b) => typeof b.verdict === 'string' && answer(scall('settings'), 'x', { verdict: b.verdict }).state === 'broken') &&
      badSettings.slice(0, 4).every((b) => /^no settings list: /.test(b.verdict)) && badSettings.slice(4).every((b) => /^its settings list holds none of the names the wallet reads for a pause of payouts \(HALTSIGNING, HALTSIGNINGBTC and the like\)$/.test(b.verdict)) &&
      told('settings', { HALTOUTBOUNDLTC: 0 }).verdict === true && told('settings', { HALTSIGNING: 0 }).verdict === true,
    badSettings.map((b) => b.verdict).join(' | '))

  // The block height and the address list as of a named block: what the
  // wallet asks both servers when each names a good vault and not the same one.
  const future500 = '{"code":2, "message":"cannot query with height in the future; please provide a valid height: invalid height", "details":[]}'
  const named = scall('addresses at a named block')
  const badHeights = [told('block height', []), told('block height', {}), told('block height', [{ chain: 'BTC', thorchain: String(HEIGHT) }]), told('block height', [{ chain: 'BTC', thorchain: 0 }]), told('block height', [{ chain: 'BTC', thorchain: 1.5 }]), told('block height', '<html>busy</html>')]
  const honoured = atNamed(inbound(), String(NAMED))
  const ignored = atNamed(inbound(), String(HEIGHT))
  const ignoredLater = atNamed(inbound(), String(HEIGHT + 1))
  const unsaid = [atNamed(inbound(), undefined), atNamed(inbound(), null)]
  const badNamed = [atNamed(inbound().filter((r) => r.chain !== 'DOGE'), String(NAMED)), atNamed(inbound({ BTC: { pub_key: '' } }), String(NAMED)), atNamed(refusedBody, String(NAMED)), atNamed('<html>busy</html>', String(NAMED))]
  const cantTell = v(sws({ name: 'a', notes: unsaid[0].ctx.notes }), sws({ name: 'b' }))
  check('E9j each server is asked for its block height and then for the address list as of a block named by number, ten blocks back, so that a server ignoring the number can\'t pass by answering with its newest list: an answer the server marks as that block\'s passes; one it marks as any other block\'s fails, in words; a height that is no height, and a named-block answer without a coin\'s address or that is no list, fail too',
    swapServers.every((s, i) => labelled(s, 'block height').url === `${XSWAP_SERVERS[i].base}/thorchain/lastblock/BTC` && typeof labelled(s, 'addresses at a named block').url === 'function' &&
      urlOf(labelled(s, 'addresses at a named block')) === `${XSWAP_SERVERS[i].base}/thorchain/inbound_addresses?height=${NAMED}` &&
      urlOf(labelled(s, 'addresses at a named block'), { height: 31_000_000 }) === `${XSWAP_SERVERS[i].base}/thorchain/inbound_addresses?height=30999990`) &&
      HEIGHT === 29012163 && NAMED === 29012153 && told('block height', recorded.lastblock).ctx.height === HEIGHT &&
      badHeights.every((b) => /^no block height: /.test(b.verdict) && b.ctx.height === undefined && answer(scall('block height'), 'x', { verdict: b.verdict }).state === 'broken') &&
      honoured.verdict === true && honoured.notes === '' && atNamed(inbound(), ` ${NAMED} `).verdict === true && atNamed(inbound(), String(30_999_990), 31_000_000).verdict === true &&
      ignored.verdict === `asked for the addresses as of block ${NAMED}, it answered for block ${HEIGHT}: it no longer honours a named block` &&
      /it answered for block 29012164: it no longer honours a named block$/.test(ignoredLater.verdict) && typeof atNamed(inbound(), '').verdict === 'string' && typeof atNamed(inbound(), String(NAMED - 1)).verdict === 'string' &&
      answer(named, 'x', { verdict: ignored.verdict }).state === 'broken' &&
      /^no Dogecoin address to send a swap to at a named block$/.test(badNamed[0].verdict) && /^no Bitcoin address to send a swap to at a named block$/.test(badNamed[1].verdict) &&
      /^no address list for a named block: /.test(badNamed[2].verdict) && /^no address list for a named block: /.test(badNamed[3].verdict) &&
      // a coin stopped at that block was already noted from the newest list, and a block the server hasn't reached is no answer at all
      atNamed(inbound({ DOGE: { halted: true } }), String(NAMED)).notes === '' && answer(named, future500, { status: 500 }).state === 'down',
    [ignored.verdict, ...badHeights.map((b) => b.verdict), ...badNamed.map((b) => b.verdict)].join(' | '))
  check('E9j2 a server that no longer says which block an answer is for can\'t be told apart from one that ignores the number: that is said in a note, never passed in silence and never failed; and the runner asks a call whose address depends on an earlier answer, and hands each check the block the server\'s own header names',
    unsaid.every((u) => u.verdict === true && /^nothing about which block its named-block answer is for \(the header that stated it is gone\), so this check can't tell whether it still honours a named block$/.test(u.notes)) &&
      cantTell.exitCode === 0 && cantTell.warns.length === 1 && /^Swap network: a says nothing about which block its named-block answer is for/.test(cantTell.warns[0]) &&
      SWAP_BLOCK_HEADER === 'grpc-metadata-x-cosmos-block-height' && /const \{ SWAP_BLOCK_HEADER, /.test(runner) &&
      /const url = typeof call\.url === 'function' \? call\.url\(ctx\) : call\.url\n/.test(runner) && /await fetch\(url, \{/.test(runner) && !/fetch\(call\.url/.test(runner) &&
      /const verdict = res\.ok \? call\.check\(text, ctx, \{ block: res\.headers\.get\(SWAP_BLOCK_HEADER\) \}\) : true/.test(runner) &&
      // the height the calls left is the line's, and the named block's address is built from it
      carried.line.height === HEIGHT && carried.got.filter((q) => q.startsWith(`GET ${XSWAP_SERVERS[0].base}/thorchain/inbound_addresses?height=${NAMED} `)).length === 2,
    unsaid.map((u) => u.notes).join(' | '))

  // The fee name: read and judged only once one is set (XSWAP_NAME). The
  // record is the recorded stranger's with made-up addresses; the fee built
  // from it stands in for the wallet's. E9k alone hands over the wallet's own
  // fee (xswapFee(), set since 2026-12-16), with a record built from what its
  // constants say, and prints nothing of that record.
  const thorOf = (record) => record.aliases.find((a) => a.chain === 'THOR').address
  const madeUpFee = { name: recorded.feeName.name, bps: 50, owner: recorded.feeName.owner, pays: thorOf(recorded.feeName), asset: '', assetPays: '' }
  const on = { fee: madeUpFee, check: checkFeeName, servers: XSWAP_SERVERS.length }
  const off = { fee: { ...madeUpFee, name: '' }, check: () => { throw new Error('a rule was run with no fee name set') }, servers: XSWAP_SERVERS.length }
  const swapWith = (feeName) => servicesFor({ CHAINS, EVM_CHAINS, SOL_CHAINS, TRON_CHAINS, tronAddressToHex, XSWAP_SERVERS, feeName }).filter((s) => s.network === 'Swap network')
  const labels = (list) => list.map((s) => s.calls.map((c) => c.label).join())
  const nm = (over) => sws({ feeRecord: recorded.feeName, height: HEIGHT, ...over })
  const strangers = { ...recorded.feeName, owner: 'thor1zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg386we8s' }
  const judged = (feeName, ...r) => verdictOf(r, feeName)
  const offCases = [off, null, undefined, { fee: null }, {}].map((feeName) => judged(feeName, nm({ name: 'a', feeRecord: {} }), nm({ name: 'b', feeRecord: strangers })))
  // the record a server's answer left is the line's, for verdictOf to judge
  const recordCarried = await probeRun(swapWith(on)[0], (call, ctx) => {
    if (call.label === 'fee name') ctx.feeRecord = recorded.feeName
    return heightAt(call, ctx)
  })
  // the wallet's own fee as the runner hands it over, and a record saying what its constants say, good for
  // a day past the 60-day note (DAY, below, is 14,400 blocks); then the same from one server with another owner
  const ownFee = { fee: xswapFee(), check: checkFeeName, servers: XSWAP_SERVERS.length }
  const ownServers = swapWith(ownFee)
  const pinRecord = { name: XSWAP_NAME, owner: xswapFee().owner, aliases: [{ chain: 'THOR', address: xswapFee().pays }], preferred_asset: '.', expire_block_height: HEIGHT + (NAME_WARN_DAYS + 1) * 14_400 }
  const ownPasses = judged(ownFee, nm({ name: 'a', feeRecord: pinRecord }), nm({ name: 'b', feeRecord: pinRecord }))
  const ownStranger = judged(ownFee, nm({ name: 'a', feeRecord: pinRecord }), nm({ name: 'b', feeRecord: { ...pinRecord, owner: strangers.owner } }))
  check('E9k with no fee name set, nothing about a name is asked or judged: no server gets the call, and results that carry a refused record pass untouched, whether the runner hands over a fee with an empty name, nothing, or half a thing; the wallet\'s own fee is what the runner hands over, and its name is set: each server is asked for THAT name\'s record at its own address, in the place E9m names, and the wallet\'s rule passes a record saying what the pins say, with nothing to note, and fails one another owner holds',
    [off, null, undefined, { fee: null }, {}].every((feeName) => labels(swapWith(feeName)).every((l) => l === SWAP_CALLS)) && labels(swapServers).every((l) => l === SWAP_CALLS) &&
      offCases.every((o) => o.exitCode === 0 && o.fails.length === 0 && o.warns.length === 0) &&
      xswapFee().name === XSWAP_NAME && XSWAP_NAME !== '' &&
      labels(ownServers).every((l) => l === 'inbound addresses,vault list,pools,settings,block height,addresses at a named block,fee name,a quote,swap progress') &&
      ownServers.length === XSWAP_SERVERS.length && ownServers.every((s, i) => labelled(s, 'fee name').url === `${XSWAP_SERVERS[i].base}/thorchain/thorname/${encodeURIComponent(XSWAP_NAME)}`) &&
      ownPasses.exitCode === 0 && ownPasses.fails.length === 0 && ownPasses.warns.length === 0 &&
      ownStranger.exitCode === 1 && ownStranger.fails.length === 1 && ownStranger.fails[0].startsWith(`Swap network: swaps: the fee name "${XSWAP_NAME}" fails the wallet's own check of its record`) &&
      /const \{ checkFeeName \} = await import\('\.\.\/src\/lib\/xswap\.ts'\)/.test(runner) &&
      /const feeName = \{ fee: xswapFee\(\), check: checkFeeName, servers: XSWAP_SERVERS\.length \}/.test(runner) &&
      /const \{ fails, warns, exitCode \} = verdictOf\(results, feeName\)/.test(runner) &&
      recordCarried.line.state === 'ok' && recordCarried.line.feeRecord === recorded.feeName && recordCarried.line.height === HEIGHT &&
      recordCarried.asked.includes('fee name') && carried.line.feeRecord === undefined,
    labels(swapWith(off)).join(' | '))
  const withName = swapWith(on)
  const ncall = labelled(withName[0], 'fee name')
  const kept = {}
  const lost = {}
  const noSuchNote = ncall.refusal(recorded.feeNameUnknown.text, lost)
  const noSuch = classifyAnswer({ status: recorded.feeNameUnknown.status, text: recorded.feeNameUnknown.text, acao: '*', cfMitigated: false, origin, verdict: true, refusal: noSuchNote })
  const badRecords = ['[]', 'null', '"t"', '<html>busy</html>'].map((text) => ncall.check(text, {}))
  check('E9m with a fee name set, each server is asked for the name\'s record after the other reads, by that name, encoded for an address: any record is kept as it came for the rule to judge; the network\'s "no such name" (HTTP 400) is the answer of a server that works, kept as a record with nothing in it and noted; any other refusal, and an answer that is no record, fail the server',
    labels(withName).every((l) => l === 'inbound addresses,vault list,pools,settings,block height,addresses at a named block,fee name,a quote,swap progress') &&
      withName.every((s, i) => labelled(s, 'fee name').url === `${XSWAP_SERVERS[i].base}/thorchain/thorname/t` && labelled(s, 'fee name').init === undefined) &&
      labelled(swapWith({ ...on, fee: { ...madeUpFee, name: 'a+b' } })[0], 'fee name').url.endsWith('/thorchain/thorname/a%2Bb') &&
      ncall.check(JSON.stringify(recorded.feeName), kept) === true && JSON.stringify(kept.feeRecord) === JSON.stringify(recorded.feeName) &&
      ncall.check(JSON.stringify(recorded.feeNameLapsed), {}) === true &&
      recorded.feeNameUnknown.status === 400 && noSuchNote === 'the network has no record of the fee name "t"' && JSON.stringify(lost.feeRecord) === '{}' &&
      noSuch.state === 'ok' && noSuch.note === noSuchNote &&
      ncall.refusal('{"code":3,"message":"not found","details":[]}', {}) === null && ncall.refusal('{"code":5,"message":"THORName doesn\'t exist: t","details":[]}', {}) === null && ncall.refusal('THORName doesn\'t exist: t', {}) === null &&
      classifyAnswer({ status: 400, text: 'x', acao: '*', cfMitigated: false, origin, verdict: true, refusal: null }).state === 'broken' &&
      badRecords.every((b) => /^no record of the fee name: /.test(b)),
    `${labels(withName)[0]} | ${noSuch.state}: ${noSuch.note}`)
  const DAY = 14_400
  const endsIn = (blocks, over = {}) => nm({ feeRecord: { ...recorded.feeName, expire_block_height: HEIGHT + blocks }, ...over })
  const goodName = judged(on, nm({ name: 'a' }), nm({ name: 'b' }))
  const seen = []
  const spy = { fee: madeUpFee, servers: 2, check: (...args) => void seen.push(args) }
  judged(spy, nm({ name: 'a', height: HEIGHT - 1 }), nm({ name: 'b', feeRecord: strangers }))
  judged(spy, nm({ name: 'b', feeRecord: strangers }))
  const refusedBy = (...r) => judged(on, ...r)
  const otherOwner = refusedBy(nm({ name: 'a' }), nm({ name: 'b', feeRecord: strangers }))
  const refusals = [
    otherOwner,
    refusedBy(nm({ name: 'a', feeRecord: recorded.feeNameWithPayoutCoin }), nm({ name: 'b', feeRecord: recorded.feeNameWithPayoutCoin })),
    refusedBy(nm({ name: 'a', feeRecord: recorded.feeNameLapsed }), nm({ name: 'b', feeRecord: recorded.feeNameLapsed })),
    refusedBy(nm({ name: 'a', feeRecord: {} }), nm({ name: 'b', feeRecord: {} })),
    refusedBy(nm({ name: 'a', feeRecord: { ...recorded.feeName, aliases: [{ chain: 'THOR', address: strangers.owner }] } }), nm({ name: 'b' })),
    refusedBy(endsIn(XSWAP_NAME_MARGIN_BLOCKS, { name: 'a' }), nm({ name: 'b' })),
    refusedBy(nm({ name: 'a', feeRecord: strangers })),
    judged({ ...on, fee: { ...madeUpFee, owner: '' } }, nm({ name: 'a' }), nm({ name: 'b' })),
    judged({ ...on, check: () => { throw new Error('the rule says no') } }, nm({ name: 'a' }), nm({ name: 'b' })),
  ]
  check('E9n the name\'s record is judged by the wallet\'s own rule, handed every server\'s record and height in the servers\' order: the recorded record passes it with nothing to note; another owner, another address paid, a payout coin the wallet doesn\'t expect, a name that has lapsed or that the network doesn\'t know, a week or less left, and a fee the wallet has only half written down each FAIL the check, once, in the wallet\'s words with what each server shows',
    goodName.exitCode === 0 && goodName.fails.length === 0 && goodName.warns.length === 0 &&
      seen.length === 2 && seen[0][0].length === 2 && seen[0][0][0] === recorded.feeName && seen[0][0][1] === strangers && seen[0][1].join() === `${HEIGHT - 1},${HEIGHT}` && seen[0][2] === madeUpFee &&
      // one server probed alone is judged alone: its answers stand in every place the rule wants one
      seen[1][0].length === 2 && seen[1][0].every((r) => r === strangers) && seen[1][1].join() === `${HEIGHT},${HEIGHT}` &&
      refusals.every((r) => r.exitCode === 1 && r.fails.length === 1 && r.warns.length === 0 && /^Swap network: swaps: the fee name "t" fails the wallet's own check of its record, so the wallet refuses every swap \("/.test(r.fails[0])) &&
      refusals.slice(0, 7).every((r) => r.fails[0].includes('("Swaps are on hold: the wallet can\'t confirm its fee record on the swap network. Nothing was sent.")')) &&
      otherOwner.fails[0].endsWith(`a shows owner ${recorded.feeName.owner}, fee paid to ${madeUpFee.pays}, payout coin none, registered to block ${recorded.feeName.expire_block_height}, at block ${HEIGHT}; b shows owner ${strangers.owner}, fee paid to ${madeUpFee.pays}, payout coin none, registered to block ${recorded.feeName.expire_block_height}, at block ${HEIGHT}.`) &&
      /payout coin ETH\.USDC-0XA0B86991C6218B36C1D19D4A2E9EB0CE3606EB48/.test(refusals[1].fails[0]) && /a shows owner none, fee paid to no address on the network's own chain, payout coin none, registered to block none/.test(refusals[2].fails[0]) &&
      /a shows no record of the name, at block/.test(refusals[3].fails[0]) && refusals[7].fails[0].includes('("Swaps to other coins aren\'t switched on in this version of the wallet.")') && refusals[8].fails[0].includes('("the rule says no")') &&
      judged(on, endsIn(XSWAP_NAME_MARGIN_BLOCKS + 1, { name: 'a' }), nm({ name: 'b' })).exitCode === 0,
    refusals.map((r) => r.fails[0]).join(' | ').slice(0, 900))
  const soon = judged(on, endsIn(59 * DAY + 7, { name: 'a' }), nm({ name: 'b' }))
  const onTheDay = judged(on, endsIn(NAME_WARN_DAYS * DAY, { name: 'a' }), endsIn(NAME_WARN_DAYS * DAY, { name: 'b' }))
  const dayAfter = judged(on, endsIn(NAME_WARN_DAYS * DAY + 1, { name: 'a' }), endsIn(NAME_WARN_DAYS * DAY + 1, { name: 'b' }))
  // the record that runs out first against the newest block, whichever server gave each
  const crossed = judged(on, endsIn(NAME_WARN_DAYS * DAY + 5, { name: 'a' }), endsIn(NAME_WARN_DAYS * DAY + 500, { name: 'b', height: HEIGHT + 5 }))
  const digits = judged(on, nm({ name: 'a', feeRecord: { ...recorded.feeName, expire_block_height: String(HEIGHT + 30 * DAY) } }), nm({ name: 'b' }))
  const downBeside = (record) => judged(on, nm({ name: 'a', feeRecord: record }), sws({ name: 'b', state: 'down', detail: 'x' }))
  const unread = [
    judged(on, nm({ name: 'a', feeRecord: strangers, state: 'busy', detail: 'x' }), nm({ name: 'b', feeRecord: strangers, state: 'bot-check', detail: 'x' })),
    judged(on, sws({ name: 'a' }), sws({ name: 'b', height: HEIGHT })), judged(on, sws({ name: 'a', feeRecord: strangers }), sws({ name: 'b' })),
  ]
  check('E9p a registration that ends within 60 days is a note that says how long is left and what it costs, counted from the record that runs out first and the newest block; a server that gave no record already has its own line, so the rule runs on the one that did; a record nobody read, or one without a height beside it, is judged by nothing; and no other job is touched',
    NAME_WARN_DAYS === 60 && soon.exitCode === 0 && soon.fails.length === 0 &&
      soon.warns.join() === `Swap network: swaps: the fee name "t" stays registered for about 59 more days (${59 * DAY + 7} blocks, to block ${HEIGHT + 59 * DAY + 7}). The wallet stops swapping a week before it runs out, so renew it on the swap network before then.` &&
      onTheDay.exitCode === 0 && onTheDay.warns.length === 1 && /for about 60 more days \(864000 blocks, /.test(onTheDay.warns[0]) && dayAfter.exitCode === 0 && dayAfter.warns.length === 0 &&
      crossed.warns.length === 1 && /for about 60 more days \(864000 blocks, /.test(crossed.warns[0]) &&
      digits.exitCode === 0 && digits.warns.length === 1 && /for about 30 more days/.test(digits.warns[0]) &&
      downBeside(recorded.feeName).fails.length === 1 && /gave no usable answer here/.test(downBeside(recorded.feeName).fails[0]) &&
      downBeside(strangers).fails.length === 2 && /the fee name "t" fails the wallet's own check/.test(downBeside(strangers).fails[1]) && /a shows owner/.test(downBeside(strangers).fails[1]) && !/b shows/.test(downBeside(strangers).fails[1]) &&
      unread.every((u) => u.fails.length === 0 && !u.warns.some((w) => /fee name/.test(w))) &&
      judged(on, svc({ feeRecord: strangers, height: HEIGHT }), svc({ network: 'Swaps', role: 'swaps', feeRecord: strangers, height: HEIGHT })).exitCode === 0,
    [...soon.warns, ...crossed.warns].join(' | '))

  // The browser permission check (review 2026-12-09, S3). A server can let any
  // origin read one path and only listed ones the rest. The fake below answers
  // as one would: `*` on the address list (a swap server's first call) and, on
  // every other path, the origin echoed for the two sites and nothing for the
  // extension ('split'); or `*` on everything ('star'). `over` answers a
  // request its own way (a Response, an Error to throw, or null for the mode's).
  const { browserAccess } = await import('./health-probes.mjs')
  const corsFake = (mode, over = () => null) => {
    const asked = []
    const slept = []
    const get = async (url, init = {}) => {
      const from = init.headers?.Origin ?? null
      asked.push({ url, from, method: init.method ?? 'GET' })
      const forced = over(url, from, asked)
      if (forced instanceof Error) throw forced
      if (forced !== null) return forced
      const acao = mode === 'star' || url.endsWith('/thorchain/inbound_addresses') ? '*' : from?.startsWith('https://') ? from : null
      return new Response('{}', { status: 200, headers: acao === null ? {} : { 'access-control-allow-origin': acao } })
    }
    return { asked, slept, io: { get, sleep: async (ms) => void slept.push(ms), retryMs: 1 } }
  }
  const [, MIRROR, EXTENSION] = WALLET_ORIGINS
  const shownAsked = (f) => f.asked.map((q) => `${q.method} ${q.url} ${q.from}`).join('\n')
  const everyCall = (s) => s.calls.flatMap((c) => [MIRROR, EXTENSION].map((from) => `GET ${urlOf(c)} ${from}`)).join('\n')
  const answerWith = (status, text, acao) => new Response(text, { status, headers: acao === null ? {} : { 'access-control-allow-origin': acao } })
  const run = async (service, mode, over, ctx = { height: HEIGHT }) => {
    const f = corsFake(mode, over)
    const problem = await browserAccess(service, ctx, f.io)
    return { problem, ctx, ...f }
  }
  const svr = swapServers[0]
  const urlAt = (label) => urlOf(labelled(svr, label))
  const starRun = await run(svr, 'star')
  const splitRun = await run(svr, 'split')
  const nameRun = await run(withName[0], 'star')
  const skipping = { ...svr, calls: [svr.calls[0], { label: 'skipped', url: 'https://never.example/x', skip: (ctx) => ctx.height === HEIGHT, check: () => true }] }
  const skipRun = await run(skipping, 'star')
  const haltedRun = await run(svr, 'star', (url) => (url === urlAt('a quote') ? answerWith(400, halted400, '*') : null))
  const haltedHidden = await run(svr, 'star', (url, from) => (url === urlAt('a quote') ? answerWith(400, halted400, from.startsWith('https://') ? from : null) : null))
  const refusedExt = await run(svr, 'star', (url, from) => (url === urlAt('a quote') && from === EXTENSION ? answerWith(403, 'Forbidden', '*') : null))
  const nameUrl = labelled(withName[0], 'fee name').url
  const unknownName = await run(withName[0], 'star', (url) => (url === nameUrl ? answerWith(recorded.feeNameUnknown.status, recorded.feeNameUnknown.text, '*') : null), { height: HEIGHT, feeRecord: recorded.feeName })
  const busyRun = await run(svr, 'star', (url, from) => (url === urlAt('pools') && from === EXTENSION ? answerWith(429, 'Too Many Requests', null) : null))
  const silentRun = await run(svr, 'star', (url, from) => (url === urlAt('vault list') && from === MIRROR ? new TypeError('fetch failed') : null))
  const glitchRun = await run(svr, 'split', (url, from, asked) =>
    url !== urlAt('inbound addresses') && from === EXTENSION ? answerWith(200, '{}', asked.filter((q) => q.url === url && q.from === EXTENSION).length === 1 ? null : '*') : null)
  const unchecked = (label, origin, detail) =>
    `nothing usable to "${label}" asked from ${origin} (${detail}), so this check can't say whether every place the wallet runs may read that call and the ones after it`
  // a server whose copy of the chain is behind, from the mirror or the extension (E9d2): no answer, so a note, whether a browser may read it or not
  const staleFrom = (origin, acao, times = 2) => run(svr, 'star', (url, from, asked) =>
    url === urlAt('a quote') && from === origin && asked.filter((q) => q.url === url && q.from === origin).length <= times ? answerWith(400, stale400, acao) : null)
  const staleMirror = await staleFrom(MIRROR, '*')
  const staleExt = await staleFrom(EXTENSION, '*')
  const staleExtHidden = await staleFrom(EXTENSION, null)
  const staleMirrorOnce = await staleFrom(MIRROR, '*', 1)
  // what a refusal from one place is called: "browsers at X are refused" only where X may not read it, or a 4xx not in the network's form
  const dust400 = '{"code":3,"message":"amount less than dust threshold: invalid request","details":[]}'
  const at = (label, origin, res) => run(svr, 'star', (url, from) => (url === urlAt(label) && from === origin ? res() : null))
  const pageExt = await at('pools', EXTENSION, () => answerWith(404, '<html>Not Found</html>', '*'))
  const ownWordsMirror = await at('a quote', MIRROR, () => answerWith(400, dust400, '*'))
  const ownWordsEchoed = await at('a quote', MIRROR, () => answerWith(400, dust400, MIRROR))
  const ownWordsHidden = await at('a quote', MIRROR, () => answerWith(400, dust400, null))
  const notModified = await at('inbound addresses', MIRROR, () => new Response(null, { status: 304, headers: { 'access-control-allow-origin': '*' } }))
  const notModifiedHidden = await at('inbound addresses', MIRROR, () => new Response(null, { status: 304 }))
  const ownWordsSaid = `a quote: asked from ${MIRROR}, the network refused it in its own words (HTTP 400: ${dust400.slice(0, 90)})`
  // every other service: the first call alone, from each of the three places, as before
  const rest = []
  for (const s of services.filter((x) => x.allNeeded !== true)) rest.push({ s, star: await run(s, 'star', undefined, {}), split: await run(s, 'split', undefined, {}) })
  const firstOnly = rest.filter(({ s, star, split }) =>
    star.problem === null && shownAsked(star) === WALLET_ORIGINS.map((from) => `${s.preflight ? 'OPTIONS' : 'GET'} ${s.calls[0].url} ${from}`).join('\n') && star.slept.join() === [250, 250, 250].map(() => s.gapMs ?? 250).join() &&
      split.problem === `browsers at ${EXTENSION} are refused` && split.asked.length === 3)
  const blockcypher = rest.filter(({ s }) => s.host === 'api.blockcypher.com')
  check('E9q browsers at all three places the wallet runs must be able to read EVERY call to a swap server, not its first call alone: each call (the named block\'s at its number, the fee name\'s only while one is set, a call that skips itself left out) is asked again from the mirror and the extension, a gap between requests; a server that lets any origin read its address list but echoes the two sites and leaves the extension out elsewhere FAILS, naming the call; a refusal the call expects passes when browsers may read it, and leaves the runner\'s record as it was; one browsers can\'t read, or a 403, fails; a busy or silent answer is a note that says what went unchecked, and stops, and so is a server saying its copy of the chain is behind, from either place, readable or not; one glitch is asked again; "browsers at X are refused" is said only of an answer X may not read or a 4xx not in the network\'s form, and a readable refusal in the network\'s own words is called that; every other service is asked about its first call alone, from the three places (BlockCypher still three requests each), and the runner hands over its ctx and its fetch',
    starRun.problem === null && starRun.asked.length === 16 && shownAsked(starRun) === everyCall(svr) && !starRun.asked.some((q) => q.from === WALLET_ORIGINS[0]) &&
      starRun.asked.filter((q) => q.url === `${XSWAP_SERVERS[0].base}/thorchain/inbound_addresses?height=${NAMED}`).length === 2 && starRun.slept.join() === Array(16).fill(250).join() &&
      splitRun.problem === `vault list: browsers can't read its answers (${EXTENSION})` && splitRun.asked.length === 5 && splitRun.slept.join() === '250,250,250,1' &&
      v(sws({ name: 'a', state: 'broken', detail: splitRun.problem }), sws({ name: 'b' })).exitCode === 1 &&
      nameRun.problem === null && nameRun.asked.length === 18 && shownAsked(nameRun) === everyCall(withName[0]) && nameRun.asked.filter((q) => q.url === nameUrl).length === 2 &&
      skipRun.problem === null && skipRun.asked.length === 2 && !skipRun.asked.some((q) => q.url.includes('never.example')) &&
      haltedRun.problem === null && haltedRun.asked.length === 16 && haltedRun.ctx.notes === undefined &&
      haltedHidden.problem === `a quote: browsers can't read its answers (${EXTENSION})` &&
      refusedExt.problem === `a quote: browsers at ${EXTENSION} are refused (HTTP 403: Forbidden)` &&
      unknownName.problem === null && unknownName.asked.length === 18 && unknownName.ctx.feeRecord === recorded.feeName &&
      busyRun.problem === null && busyRun.ctx.notes?.join() === unchecked('pools', EXTENSION, 'too many requests just now') && busyRun.asked.length === 6 && busyRun.slept.join() === '250,250,250,250,250' &&
      silentRun.problem === null && /^nothing usable to "vault list" asked from https:\/\/wallet\.[^ ]+ \(no answer \(fetch failed\)\), so this check can't say/.test(silentRun.ctx.notes?.join() ?? '') && silentRun.asked.length === 4 &&
      glitchRun.problem === null && glitchRun.asked.length === 16 + 7 &&
      staleMirror.problem === null && staleMirror.ctx.notes?.join('|') === unchecked('a quote', MIRROR, behind(400)) && staleMirror.asked.length === 14 &&
      staleExt.problem === null && staleExt.ctx.notes?.join('|') === unchecked('a quote', EXTENSION, behind(400)) && staleExt.asked.length === 15 &&
      staleExtHidden.problem === null && staleExtHidden.ctx.notes?.join('|') === unchecked('a quote', EXTENSION, behind(400)) &&
      staleMirrorOnce.problem === null && staleMirrorOnce.ctx.notes === undefined && staleMirrorOnce.asked.length === 17 &&
      pageExt.problem === `pools: browsers at ${EXTENSION} are refused (HTTP 404: <html>Not Found</html>)` &&
      ownWordsMirror.problem === ownWordsSaid && ownWordsEchoed.problem === ownWordsSaid &&
      ownWordsHidden.problem === `a quote: browsers at ${MIRROR} are refused (HTTP 400: ${dust400.slice(0, 90)})` &&
      notModified.problem === `inbound addresses: asked from ${MIRROR}, it answered HTTP 304` && notModifiedHidden.problem === `inbound addresses: browsers at ${MIRROR} are refused (HTTP 304)` &&
      rest.length === services.length - 2 && firstOnly.length === rest.length && blockcypher.length === 2 && blockcypher.every(({ star }) => star.asked.length === 3) &&
      /const \[ORIGIN\] = WALLET_ORIGINS\n/.test(runner) && /headers: \{ Origin: ORIGIN, \.\.\.init\?\.headers \}/.test(runner) &&
      /const get = \(url, init\) => fetch\(url, \{ \.\.\.init, signal: AbortSignal\.timeout\(TIMEOUT_MS\) \}\)\n/.test(runner) && !/calls\[0\]/.test(runner),
    [splitRun.problem, haltedHidden.problem, refusedExt.problem, ...(busyRun.ctx.notes ?? []), ...(staleMirror.ctx.notes ?? []), pageExt.problem, ownWordsMirror.problem, ownWordsHidden.problem, notModified.problem,
      `${rest.length - firstOnly.length} other services asked otherwise`].join(' | '))

  // The runner's probe (health-probes.mjs probeService; review 2026-12-09,
  // TD4): the permission check above must be REACHED, whenever every call of
  // a service was ok and only then. Run here with every call answering as a
  // working server's would, it must make browserAccess's requests; a call
  // still broken or silent after its second try, or busy, ends the probe
  // before them. It also counts what one run costs: 24 requests a swap
  // server (27 with a fee name), and ten of BlockCypher's hourly budget.
  const allOk = await probeRun(svr, heightAt)
  const allOkNamed = await probeRun(withName[0], heightAt)
  const others = []
  for (const s of services.filter((x) => x.allNeeded !== true)) others.push({ s, p: await probeRun(s) })
  const bcProbes = others.filter(({ s }) => s.host === 'api.blockcypher.com')
  const bcSpent = bcProbes.reduce((n, { p }) => n + p.asked.length + p.got.length, 0)
  const failing = (label, a) => probeRun(svr, (call, ctx) => (call.label === label ? a : heightAt(call, ctx)))
  const downTwice = await failing('pools', { state: 'down', detail: 'server error (HTTP 503)' })
  const brokenTwice = await failing('a quote', { state: 'broken', detail: 'no quote: {}' })
  const busyCall = await failing('settings', { state: 'busy', detail: 'too many requests just now' })
  const glitchOnce = await probeRun(svr, (call, ctx, asked) =>
    call.label === 'pools' && asked.filter((l) => l === 'pools').length === 1 ? { state: 'down', detail: 'server error (HTTP 503)' } : heightAt(call, ctx))
  const slowOk = await failing('pools', { ms: 7_000 })
  const slowRefused = await probeRun(svr, (call, ctx) => (call.label === 'pools' ? { ms: 7_000 } : heightAt(call, ctx)),
    (url, from) => (from === EXTENSION && url !== urlAt('inbound addresses') ? answerWith(200, '{}', null) : null))
  const solDepth = await probeRun(services.find((s) => s.chainId === 'sol' && s.role === 'node'), (call, ctx) => {
    if (call.label === 'newest block') ctx.historyHours = 30
    return null
  })
  const callsOf = (s) => s.calls.map((c) => c.label)
  check('E9q2 the runner\'s probe reaches the browser permission check whenever every call of a service was ok, and only then: with every call answering, a swap server gets its 8 calls and then the 16 requests of the permission check (24; 27 with a fee name: 9 and 18), and every other service its calls and then its first call from the three places (BlockCypher\'s two services 2 and 3 each: ten of its hourly budget); a call still silent or broken after a second try, or busy, gives the line and nothing after it is asked; one glitch is asked again and the probe goes on; a slow service is "slow" once the permission check passes and broken when it fails; what the calls leave is the line\'s (history depth too); and the runner probes every service through it with its own ask, get and sleep',
    allOk.line.state === 'ok' && allOk.asked.join() === callsOf(svr).join() && allOk.got.join('\n') === everyCall(svr) && allOk.asked.length + allOk.got.length === 24 &&
      allOkNamed.line.state === 'ok' && allOkNamed.asked.join() === callsOf(withName[0]).join() && allOkNamed.got.join('\n') === everyCall(withName[0]) && allOkNamed.asked.length + allOkNamed.got.length === 27 &&
      allOk.slept.join() === Array(8 + 16).fill(250).join() &&
      others.length === services.length - 2 &&
      others.every(({ s, p }) => p.line.state === 'ok' && p.asked.join() === callsOf(s).filter((l, i) => s.calls[i].skip === undefined).join() &&
        p.got.join('\n') === WALLET_ORIGINS.map((from) => `${s.preflight ? 'OPTIONS' : 'GET'} ${s.calls[0].url} ${from}`).join('\n')) &&
      bcProbes.length === 2 && bcProbes.every(({ p }) => p.asked.length === 2 && p.got.length === 3) && bcSpent === 10 &&
      downTwice.line.state === 'down' && downTwice.line.detail === 'pools: server error (HTTP 503)' && downTwice.asked.join() === 'inbound addresses,vault list,pools,pools' && downTwice.got.length === 0 &&
      downTwice.slept.join() === '250,250,1' &&
      brokenTwice.line.state === 'broken' && brokenTwice.line.detail === 'a quote: no quote: {}' && brokenTwice.asked.filter((l) => l === 'a quote').length === 2 && brokenTwice.got.length === 0 &&
      busyCall.line.state === 'busy' && busyCall.asked.join() === 'inbound addresses,vault list,pools,settings' && busyCall.got.length === 0 &&
      glitchOnce.line.state === 'ok' && glitchOnce.asked.length === 9 && glitchOnce.got.length === 16 &&
      slowOk.line.state === 'slow' && slowOk.line.ms === 7_000 && slowOk.got.length === 16 &&
      slowRefused.line.state === 'broken' && slowRefused.line.detail === `vault list: browsers can't read its answers (${EXTENSION})` &&
      solDepth.line.state === 'ok' && solDepth.line.historyHours === 30 &&
      /const probe = \(service\) => probeService\(service, \{ ask, get, sleep, retryMs: RETRY_MS, slowMs: SLOW_MS \}\)\n/.test(runner) &&
      /for \(const s of list\) out\.push\(await probe\(s\)\)/.test(runner) && !/browserAccess\(|async function probe\b/.test(runner),
    `${allOk.asked.length} + ${allOk.got.length} a swap server, ${allOkNamed.asked.length} + ${allOkNamed.got.length} with a fee name; BlockCypher ${bcSpent}; ` +
      `${allOk.line.state} | ${downTwice.line.state}: ${downTwice.line.detail} (${downTwice.got.length} permission requests) | ${slowRefused.line.state}: ${slowRefused.line.detail}`)
  // Dogecoin's raw-transaction source (2.9.1): SoChain's answer is held to the hash, as the wallet holds it
  const so = services.find((s) => s.host === 'sochain.com')
  const SO = JSON.parse(read('scripts/fixtures/sochain-answers.json'))
  const soRaw = so?.calls.find((c) => c.label === 'raw transaction')
  const lied = structuredClone(SO.dogeFund.body)
  lied.data.outputs[0].value = '21467.40000000' // ten times the coin
  const soOk = soRaw && answer(soRaw, JSON.stringify(SO.dogeFund.body))
  const soLie = soRaw && answer(soRaw, JSON.stringify(lied))
  const soJunk = soRaw && answer(soRaw, '<html>Just a moment</html>')
  check('E10 SoChain, Dogecoin\'s source of raw transactions, is asked for a known transaction and passes only when the bytes rebuilt from its answer hash to it: a lie about one amount fails it',
    so?.role === 'rawtx' && so.backup === true && soRaw?.url === `https://sochain.com/api/v3/transaction/DOGE/${SO.dogeFund.txid}` &&
      soOk?.state === 'ok' && soLie?.state === 'broken' && /isn't d1e3b968a736/.test(soLie.detail) && soJunk?.state === 'broken',
    [soOk, soLie, soJunk].map((r) => r && `${r.state}${r.detail ? ` (${r.detail})` : ''}`).join(' | '))
  const soCtx = {}
  const tipRead = soRaw?.check(JSON.stringify(SO.dogeFund.body), soCtx)
  const fundTip = SO.dogeFund.body.data.block_height + SO.dogeFund.body.data.confirmations - 1
  const soLag = markLagging([
    { network: 'Dogecoin', chainId: 'doge', role: 'data', name: 'bitcore', state: 'ok', detail: '', ms: 1, height: 6503111 },
    { network: 'Dogecoin', chainId: 'doge', role: 'rawtx', name: 'sochain', state: 'ok', detail: '', ms: 1, height: 6503080 },
  ])
  const alone = verdictOf([
    { network: 'Dogecoin', chainId: 'doge', role: 'data', name: 'blockcypher', state: 'down', detail: 'x', ms: 1 },
    { network: 'Dogecoin', chainId: 'doge', role: 'data', name: 'bitcore', state: 'down', detail: 'x', ms: 1 },
    { network: 'Dogecoin', chainId: 'doge', role: 'rawtx', name: 'sochain', state: 'ok', detail: '', ms: 1 },
  ])
  // the services' own records, as utxoProvider and rawTxSource build them, so `rawTx` and `backup` come from the probes
  const dogeSvc = (name) => services.find((x) => x.chainId === 'doge' && x.name === name)
  const asResult = (svc, state) => ({ ...svc, calls: undefined, state, detail: state === 'ok' ? '' : 'x', ms: 1 })
  const soDown = verdictOf([asResult(dogeSvc('blockcypher'), 'ok'), asResult(dogeSvc('bitcore'), 'ok'), asResult(so, 'down')])
  check('E10b ...asked nothing the wallet doesn\'t ask (its one call; its tip is read from that answer, block plus confirmations), its tip held to the data services\' (31 blocks behind Bitcore is lagging); a job of its own: answering, it doesn\'t hide that nothing lists Dogecoin\'s coins, and down while BlockCypher serves the same transactions, it is a note, not a failure',
    so?.calls.length === 1 && tipRead === true && soCtx.height === fundTip && soLag[1].state === 'lagging' && /31 blocks behind bitcore/.test(soLag[1].detail) &&
      alone.exitCode === 1 && alone.fails.some((f) => /Dogecoin: data: nothing answered/.test(f)) &&
      soDown.exitCode === 0 && soDown.warns.some((w) => /Dogecoin: rawtx: nothing answered; blockcypher serves the same transactions meanwhile/.test(w)),
    `${soLag[1].state} ${soLag[1].detail}; ${alone.fails.join(' | ')}; ${soDown.warns.join(' | ')}`)
  const noneServes = verdictOf([asResult(dogeSvc('blockcypher'), 'down'), asResult(dogeSvc('bitcore'), 'ok'), asResult(so, 'down')])
  check('E10c ...but with BlockCypher down too, nothing serves Dogecoin\'s funding transactions: a failure, never "the regular services cover it" (review of 2.9.1)',
    dogeSvc('blockcypher')?.rawTx === true && dogeSvc('bitcore')?.rawTx === false && noneServes.exitCode === 1 && noneServes.fails.some((f) => /Dogecoin: rawtx: nothing answered\./.test(f)),
    `${noneServes.fails.join(' | ')}; ${noneServes.warns.join(' | ')}`)

  const pkg = JSON.parse(read('package.json'))
  check('E7 npm run check:health runs it, and it stays out of the offline suite CI runs (it needs the network)',
    /check-health\.mjs/.test(pkg.scripts['check:health']) && !/\bhealth\b/.test(pkg.scripts['check:offline']))
}

console.log('--- F. what PRIVACY.md says the wallet keeps, and what passes to a Ledger ---')
{
  const privacy = read('PRIVACY.md')
  const flat = (s) => s.replace(/\s+/g, ' ')
  const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : /\.tsx?$/.test(f) ? [join(d, f)] : []))
  const texts = walk('src').map((f) => [f, read(f)])

  // F1 (audit 2026-12-16, docs-5): README says PRIVACY.md lists exactly what stays on the device, and
  // its list of settings kept unencrypted left out two flags the code writes in the clear. Every write
  // to storage in src/ is read here, with the key it writes; each key is in this table, with the
  // words PRIVACY.md describes it in (a key written in the clear, in that list's own words).
  const keyOf = new Map()
  for (const [, t] of texts) for (const m of t.matchAll(/\bconst ([A-Z_]+) = '(kailah\.[A-Za-z0-9._-]+)'/g)) keyOf.set(m[1], m[2])
  const written = new Map() // key -> where it is written
  const unread = []
  for (const [f, t] of texts) {
    for (const m of t.matchAll(/\b(?:setItem|storageSet)\(\s*([^,)]+)/g)) {
      const arg = m[1].trim()
      if (f === join('src', 'components', 'ui.ts') && /^key\b/.test(arg)) continue // the helper itself; its callers are read
      const key = f === join('src', 'lib', 'securestore.ts') && arg === 'PREFIX + name' ? 'kailah.sec.' : /^'(kailah\.[^']+)'$/.exec(arg)?.[1] ?? keyOf.get(arg)
      if (key === undefined) unread.push(`${f}: ${arg}`)
      else written.set(key, f)
    }
  }
  const ENCRYPTED = {
    'kailah.vault.v1': 'your recovery phrase, encrypted',
    'kailah.biovault.v1': 'a second encrypted copy of your vault',
    'kailah.sec.': 'Encrypted caches:',
  }
  const PLAIN = {
    'kailah.mode': 'practice or real mode',
    'kailah.realAck': 'whether you have confirmed the switch to real mode',
    'kailah.notify': 'whether payment alerts are on',
    'kailah.storageNudge': 'whether you dismissed the reminder to keep your recovery phrase somewhere safe',
    'kailah.tipcache.v1': 'the latest block heights',
    'kailah.provider.v1': 'which data provider answered last',
  }
  const settings = flat(/\*\*A few non-sensitive settings, unencrypted:\*\*([\s\S]*?)\n\n/.exec(privacy)?.[1] ?? '')
  const wrong = [
    ...unread.map((u) => `a write whose key this check can't read: ${u}`),
    ...[...written.keys()].filter((k) => !(k in ENCRYPTED) && !(k in PLAIN)).map((k) => `${k} (${written.get(k)}) is in neither table: say in PRIVACY.md what it holds`),
    ...Object.entries(PLAIN).filter(([, words]) => !settings.includes(words)).map(([k, words]) => `the unencrypted settings don't say "${words}" (${k})`),
    ...Object.entries(ENCRYPTED).filter(([, words]) => !flat(privacy).includes(words)).map(([k, words]) => `PRIVACY.md doesn't say "${words}" (${k})`),
    ...[...Object.keys(PLAIN), ...Object.keys(ENCRYPTED)].filter((k) => !written.has(k)).map((k) => `${k} is no longer written: take it out of the table and the policy`),
  ]
  check('F1 every storage key the code writes is one PRIVACY.md describes, and each written in the clear is in its list of unencrypted settings (it left out the real-mode confirmation and the dismissed reminder to keep the recovery phrase safe)',
    wrong.length === 0, wrong.join('; ') || `${written.size} keys, ${Object.keys(PLAIN).length} of them in the clear`)

  // F2 (docs-5): the policy sent readers to "Verifying a build" in the README, a section that isn't there.
  const readme = read('README.md')
  const pointers = [...flat(privacy).matchAll(/"([^"]+)" in the README/g)].map((m) => m[1])
  const missing = pointers.filter((p) => !readme.includes(`**${p}.**`) && !new RegExp(`^#+ ${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm').test(readme))
  check('F2 every README section PRIVACY.md points to is there, by its own title', pointers.length > 0 && missing.length === 0, missing.join(', ') || pointers.join(', '))

  // F3 (audit 2026-12-16, docs-4): the policy said only public keys and signatures pass between the
  // Ledger and the wallet, but the wallet sends the device the payment and the coins it spends, and
  // reads addresses and the open app's name and version back. Every request the Ledger code makes of
  // a device, and every one the Bitcoin app makes of the wallet, is here with the words that cover it.
  const ledgerLine = flat(/- \*\*Ledger:\*\*([\s\S]*?)(?:\n\n|\n- )/.exec(privacy)?.[1] ?? '')
  const names = (file, table) => [...(new RegExp(`const ${table} = \\{([^}]*)\\}`).exec(read(file))?.[1] ?? '').matchAll(/([A-Z_]+):/g)].map((m) => m[1])
  const requests = [...names('src/lib/ledger/btcapp.ts', 'INS'), ...names('src/lib/ledger/btcapp.ts', 'CMD'), ...names('src/lib/ledger/legacyapp.ts', 'INS')]
  if (/sendApdu\(\s*t,\s*0xb0,\s*0x01\b/.test(read('src/lib/ledger/index.ts'))) requests.push('GET_APP_AND_VERSION')
  const PAYMENT = 'the payment to sign'
  const COVERS = {
    GET_EXTENDED_PUBKEY: ['public keys'],
    GET_MASTER_FINGERPRINT: ['public keys'], // the fingerprint of the device's master public key
    GET_WALLET_ADDRESS: ['addresses'],
    SIGN_PSBT: [PAYMENT, 'signatures'],
    YIELD: ['signatures'], // how the Bitcoin app hands each signature back
    GET_PREIMAGE: [PAYMENT], GET_MERKLE_LEAF_PROOF: [PAYMENT], GET_MERKLE_LEAF_INDEX: [PAYMENT], GET_MORE_ELEMENTS: [PAYMENT], // the app asking for parts of it
    GET_WALLET_PUBLIC_KEY: ['public keys', 'addresses'],
    GET_TRUSTED_INPUT: [PAYMENT, 'signatures'], // a coin the payment spends in, the device's signed copy of it back
    HASH_INPUT_START: [PAYMENT], HASH_INPUT_FINALIZE_FULL: [PAYMENT],
    HASH_SIGN: ['signatures'],
    GET_APP_AND_VERSION: ["the open app's name and version"],
  }
  const uncovered = [
    ...requests.filter((r) => !(r in COVERS)).map((r) => `${r}: a request this check doesn't know`),
    ...requests.filter((r) => r in COVERS).flatMap((r) => COVERS[r].filter((w) => !ledgerLine.includes(w)).map((w) => `${r}: "${w}"`)),
    ...(/the Ledger's keys never leave it/.test(ledgerLine) ? [] : ['the Ledger\'s keys never leaving it']),
  ]
  check('F3 PRIVACY.md\'s Ledger line covers every request the wallet\'s Ledger code makes: the payment goes to the device, public keys, addresses, signatures and the open app\'s name and version come back, and its keys never leave it',
    requests.length >= 15 && uncovered.length === 0, uncovered.join('; ') || `${requests.length} requests`)
}

console.log('--- G. a page that says something when the app\'s script doesn\'t load (audit 2026-12-16) ---')
{
  // index.html's body was an empty #root that only main.tsx's render fills: when the page arrived
  // and its script didn't (a flaky link, a deploy swapping files between the two requests, scripts
  // off), the installed app showed an empty screen with no reload control (r2surfaces-2). Its own
  // words now sit inside #root, plain HTML that the CSP has nothing against, and React replaces them.
  const { BOOT_FALLBACK, extensionHtml } = await import('../extension/plugin.ts')
  const page = read('index.html')
  const body = page.slice(page.indexOf('<body>'), page.indexOf('</body>'))
  const css = read('src/styles.css')
  const main = read('src/main.tsx')
  check('G1 index.html holds words of its own inside #root, with a link that reloads the page (href=""), and a <noscript> line; no inline script, style or handler',
    BOOT_FALLBACK.test(page) && /Opening Kailah Wallet… If it doesn't open, <a href="">reload the page<\/a>\./.test(body) &&
      /<div id="root">[\s\S]*<noscript><p>Kailah Wallet needs JavaScript\.[^<]*<\/p><\/noscript>\s*<\/div>/.test(body) &&
      [...page.matchAll(/<script\b[^>]*>/g)].every((m) => /\bsrc="/.test(m[0])) && !/<style\b|\sstyle\s*=|\son[a-z]+\s*=/i.test(page))
  check('G2 main.tsx renders into #root with createRoot, which replaces those words on its first render',
    /createRoot\(document\.getElementById\('root'\)!\)\.render\(/.test(main))
  check('G3 styles.css keeps them hidden for their first three seconds (a normal start never flashes them); without the stylesheet they show at once',
    /\.boot-fallback \{[^}]*animation: boot-fallback-in 0s 3s both;[^}]*\}/.test(css) &&
      /@keyframes boot-fallback-in \{\s*from \{\s*visibility: hidden;\s*\}\s*to \{\s*visibility: visible;\s*\}\s*\}/.test(css))
  check('G3b ...and with scripts off the "Opening… reload" line stays hidden, leaving the <noscript> line alone (review of round 2, 2026-12-16)',
    /@media \(scripting: none\) \{\s*\.boot-fallback \{\s*display: none;\s*\}\s*\}/.test(css))
  check('G4 the extension\'s rewrite of index.html keeps them, and its build refuses a page without them',
    BOOT_FALLBACK.test(extensionHtml(page)) && /if \(!BOOT_FALLBACK\.test\(html\)\) throw/.test(read('extension/plugin.ts')))
  // CI builds both before it runs these suites; here they may not exist
  const { existsSync } = await import('node:fs')
  for (const [name, file] of [['web build', 'dist/index.html'], ['extension build', 'dist-extension/index.html']]) {
    if (existsSync(file)) check(`G5 the ${name}'s ${file} carries them inside #root`, BOOT_FALLBACK.test(read(file)))
    else console.log(`NOTE G5 ${file} isn't built here (CI builds it before this suite), so the ${name}'s page wasn't read`)
  }
}

console.log('--- L. the local preview servers serve their own folder, to this Mac only (audit 2026-12-16) ---')
{
  // serve-dist joined the request's decoded path onto dist/ and listened on every interface: while it
  // ran, anyone who could reach this Mac could read any file the user can (/..%2f.. up to the store
  // upload key). Both servers run here for real, on a spare port, over a scratch folder with a file
  // planted just outside it; each traversal must give the folder's own page, never that file.
  const { spawn } = await import('node:child_process')
  const http = await import('node:http')
  const { mkdirSync } = await import('node:fs')
  const base = mkdtempSync(join(tmpdir(), 'kailah-serve-'))
  const root = join(base, 'root')
  mkdirSync(root)
  writeFileSync(join(root, 'index.html'), 'THE PAGE')
  writeFileSync(join(root, '_headers'), '/*\n  X-Content-Type-Options: nosniff\n')
  writeFileSync(join(base, 'secret.txt'), 'SECRET OUTSIDE THE ROOT')
  const get = (port, path) =>
    new Promise((done) => {
      const req = http.get({ host: '127.0.0.1', port, path }, (res) => {
        let body = ''
        res.on('data', (c) => (body += c))
        res.on('end', () => done({ status: res.statusCode, body }))
      })
      req.on('error', (e) => done({ status: 0, body: String(e.message) }))
      req.setTimeout(5_000, () => req.destroy(new Error('timeout')))
    })
  const TRIES = ['/../secret.txt', '/..%2fsecret.txt', '/%2e%2e/secret.txt', '/%2e%2e%2fsecret.txt', '/..%5csecret.txt', '/x/../../secret.txt', '/%2e%2e%2f%2e%2e%2f' + base.slice(1).split('/').join('%2f') + '%2fsecret.txt']
  for (const [name, script, port] of [['serve-dist', 'scripts/serve-dist.mjs', 47173], ['serve-site', 'scripts/serve-site.mjs', 47174]]) {
    const child = spawn(process.execPath, [script], { env: { ...process.env, SERVE_ROOT: root, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] })
    const ready = await new Promise((done) => {
      const t = setTimeout(() => done(false), 8_000)
      child.stdout.on('data', (d) => { if (/preview on/.test(String(d))) { clearTimeout(t); done(true) } })
      child.on('exit', () => { clearTimeout(t); done(false) })
    })
    const leaked = []
    if (ready) for (const t of TRIES) if ((await get(port, t)).body.includes('SECRET')) leaked.push(t)
    const page = ready ? await get(port, '/') : { body: '' }
    const src = readFileSync(script, 'utf8')
    child.kill()
    check(`L1 ${name} never serves a file outside its own folder, however the path is written (${TRIES.length} ways, encoded and not), and still serves the folder's page`,
      ready && leaked.length === 0 && page.body.includes('THE PAGE'), ready ? (leaked.length ? `leaked by ${leaked.join(' ')}` : 'contained') : 'the server did not start')
    check(`L2 ${name} listens on 127.0.0.1 only, never on every interface, and resolves a request inside its folder`,
      /\.listen\(PORT, (?:HOST|'127\.0\.0\.1'), /.test(src) && (!/const HOST = /.test(src) || /const HOST = '127\.0\.0\.1'/.test(src)) &&
        /let p = resolve\(ROOT, '\.' \+ rel\)\s*\n\s*if \(p !== ROOT && !p\.startsWith\(ROOT \+ sep\)\) p = ROOT/.test(src))
  }
  rmSync(base, { recursive: true, force: true })
}

console.log(failures === 0 ? '\nAll header checks passed.' : `\n${failures} CHECK(S) FAILED.`)
process.exit(failures === 0 ? 0 : 1)
