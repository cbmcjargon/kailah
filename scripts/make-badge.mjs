// Renders the payment alerts' Android badge, public/badge-96.png, from the K
// in public/icon.svg: white strokes on a transparent background.
//   node scripts/make-badge.mjs
// Android draws a notification badge from its alpha channel alone, so the
// app icon (an opaque rounded square) came out as a plain white square in the
// status bar (audit 2026-12-16, r2surfaces-5). The PNG is committed, like the
// extension's icons; rerun this only when the logo changes. sharp is already
// a devDependency. check-sw E holds the result.
import sharp from 'sharp'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const icon = readFileSync(fileURLToPath(new URL('../public/icon.svg', import.meta.url)), 'utf8')
const k = /<path d="([^"]+)"[^>]*stroke-width="(\d+)"/.exec(icon)
if (k === null) throw new Error('public/icon.svg: no K path found')
// The K spans x 196-332 and y 148-364 of the icon's 512 (strokes and round
// caps included); the square around it leaves about a pixel of the 24 dp
// badge's edge clear, as Android's icon grid asks.
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="144 136 240 240" width="960" height="960">
  <path d="${k[1]}" stroke="#ffffff" stroke-width="${k[2]}" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
</svg>`
const out = fileURLToPath(new URL('../public/badge-96.png', import.meta.url))
await sharp(Buffer.from(svg)).resize(96, 96).png({ compressionLevel: 9 }).toFile(out)
console.log('public/badge-96.png')
