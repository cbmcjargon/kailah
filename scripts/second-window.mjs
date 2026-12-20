// second-window.mjs — another window of the wallet, for the offline checks.
//
// Two windows of the wallet share one storage and nothing else: each has a
// secure store of its own (its mirror, its key) over the same localStorage.
// A second import of a module alone would share this window's store, and so
// its memory. So the second window is a copy of the modules asked for and of
// every module they load (static value imports, followed to the end; `import
// type` loads nothing), in a folder of its own, imported from there. Its
// store reads and writes the same globalThis.localStorage as this one.
//
//   const B = await secondWindow(['src/lib/securestore.ts', 'src/lib/hwaccount.ts'])
//   await B['src/lib/securestore.ts'].unlockSecureStore(MN)
//
// Used by check-hw, check-netprefs and check-contacts. In the browser a
// window hears of another's write through the storage event, which re-reads
// the name (securestore's onStorage): a check does that by calling
// refreshSecure on the window that should hear of it.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const bare = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const imports = (s) =>
  [...bare(s).matchAll(/(?:^|\n)\s*(?:import|export)\s+(type\s+)?(?:([\w*${}\s,]+?)\s+from\s+)?['"]([^'"]+)['"]/g)].map((m) => ({
    type: m[1] !== undefined || /^\{\s*(?:type\s+[\w$]+(?:\s+as\s+[\w$]+)?\s*,?\s*)+\}$/.test((m[2] ?? '').trim()),
    from: m[3],
  }))

/** The files (paths from the repository's root) `start` loads with it, itself included. */
export function reach(start) {
  const seen = new Set()
  const todo = [start]
  while (todo.length > 0) {
    const f = todo.pop()
    if (seen.has(f) || !existsSync(join(ROOT, f))) continue
    seen.add(f)
    for (const i of imports(readFileSync(join(ROOT, f), 'utf8'))) {
      if (!i.type && i.from.startsWith('.')) todo.push(join(dirname(f), i.from).split('\\').join('/').replace(/\.ts$/, '') + '.ts')
    }
  }
  return seen
}

/** Import `modules` (paths from the repository's root) as another window: returns each module by its path. */
export async function secondWindow(modules) {
  const dir = mkdtempSync(join(tmpdir(), 'kailah-window-'))
  process.on('exit', () => rmSync(dir, { recursive: true, force: true }))
  for (const f of new Set(modules.flatMap((m) => [...reach(m)]))) {
    mkdirSync(dirname(join(dir, f)), { recursive: true })
    copyFileSync(join(ROOT, f), join(dir, f))
  }
  writeFileSync(join(dir, 'package.json'), '{ "type": "module" }\n')
  symlinkSync(join(ROOT, 'node_modules'), join(dir, 'node_modules'), 'dir')
  const out = {}
  for (const m of modules) out[m] = await import(pathToFileURL(join(dir, m)).href)
  return out
}
