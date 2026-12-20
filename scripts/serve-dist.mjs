// Serve dist/ with the exact security headers from public/_headers, so the
// production CSP (incl. Trusted Types) can be exercised locally:
//   npm run build && node scripts/serve-dist.mjs   (or the dist-preview launch config)
//
// This Mac only, and dist/ only (audit 2026-12-16): it listens on 127.0.0.1,
// never on every interface, and a request path is resolved inside dist/ and
// refused past it. Before, it joined the request's decoded path onto dist/
// and listened everywhere, so anyone who could reach this Mac while it ran
// could read any file the user can (/..%2f..%2f.. — the store upload key
// included). check-headers L holds both. SERVE_ROOT and PORT exist for that
// check; the launch config passes neither.
import { createServer } from 'node:http'
import { readFileSync, existsSync, statSync } from 'node:fs'
import { join, extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
const ROOT = resolve(process.env.SERVE_ROOT ?? fileURLToPath(new URL('../dist', import.meta.url)))
const PORT = Number(process.env.PORT) || 4173
const HOST = '127.0.0.1'
const headers = {}
for (const line of readFileSync(fileURLToPath(new URL('../public/_headers', import.meta.url)), 'utf8').split('\n')) {
  const m = /^\s+([A-Za-z-]+):\s*(.*)$/.exec(line)
  if (m) headers[m[1]] = m[2]
}
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' }
createServer((req, res) => {
  let rel
  try {
    rel = decodeURIComponent((req.url ?? '/').split('?')[0])
  } catch {
    rel = '/'
  }
  // resolved inside dist/: a path that would leave it is the page itself, like any unknown path
  let p = resolve(ROOT, '.' + rel)
  if (p !== ROOT && !p.startsWith(ROOT + sep)) p = ROOT
  if (!existsSync(p) || statSync(p).isDirectory()) p = join(ROOT, 'index.html')
  res.writeHead(200, { ...headers, 'Content-Type': types[extname(p)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' })
  res.end(readFileSync(p))
}).listen(PORT, HOST, () => console.log(`dist preview on http://localhost:${PORT}`))
