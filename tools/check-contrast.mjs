// Audits the light/dark HIG token palette. Fails when text falls below WCAG AA (4.5:1).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const css = fs.readFileSync(path.resolve(here, '..', 'plugin', 'public', 'styles.css'), 'utf8')

function parseTokens(block) {
  const tokens = {}
  for (const match of block.matchAll(/--([a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;/g)) tokens[match[1]] = match[2]
  return tokens
}
const lightBlock = /:root\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] || ''
const darkBlock = /:root\[data-theme="dark"\]\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] || ''
const light = parseTokens(lightBlock)
const dark = parseTokens(darkBlock)
if (!Object.keys(light).length || !Object.keys(dark).length) throw new Error('could not parse light/dark tokens')

function rgb(hex) {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
function linear(channel) {
  const c = channel / 255
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}
function luminance(hex) {
  const [r, g, b] = rgb(hex)
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
}
function contrast(a, b) {
  const x = luminance(a)
  const y = luminance(b)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

// Every pair is an actual text/background usage in the mobile UI (normal text => 4.5:1).
const pairs = [
  ['text', 'bg', 'body text on grouped background'],
  ['text', 'surface', 'row title on inset card'],
  ['text-2', 'bg', 'secondary text on grouped background'],
  ['text-2', 'surface', 'secondary text on inset card'],
  ['text-3', 'bg', 'tertiary label on grouped background'],
  ['text-3', 'surface', 'tertiary label on inset card'],
  ['text-3', 'surface-2', 'tertiary label on secondary surface'],
  ['text-3', 'fill', 'placeholder on filled field'],
  ['accent', 'bg', 'accent text on grouped background'],
  ['accent', 'surface', 'accent text on inset card'],
  ['accent', 'surface-2', 'accent text on secondary surface'],
  ['accent', 'code-bg', 'copy-code accent label on code surface'],
  ['on-accent', 'accent-strong', 'white label on filled accent button'],
  ['text', 'segment-active', 'selected segmented-control label'],
  ['text-2', 'fill', 'inactive segmented-control label on track'],
  ['running', 'running-bg', 'running label on running badge'],
  ['running', 'surface', 'running label on inset card'],
  ['danger', 'danger-bg', 'destructive label on danger wash'],
  ['danger', 'surface', 'destructive label on inset card'],
  ['code-text', 'code-bg', 'code text on code surface'],
  ['code-muted', 'code-bg', 'code label on code surface'],
]

let failed = 0
for (const [name, tokens] of [['light', light], ['dark', dark]]) {
  console.log(`\n${name} theme`)
  for (const [fgName, bgName, usage] of pairs) {
    const fg = tokens[fgName]
    const bg = tokens[bgName]
    if (!fg || !bg) throw new Error(`${name}: missing token ${!fg ? fgName : bgName}`)
    const ratio = contrast(fg, bg)
    const ok = ratio >= 4.5
    if (!ok) failed += 1
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${ratio.toFixed(2)}:1  ${fgName} ${fg} on ${bgName} ${bg} — ${usage}`)
  }
}
if (failed) {
  console.error(`\n${failed} contrast pair(s) below 4.5:1`)
  process.exit(1)
}
console.log(`\nAll ${pairs.length * 2} light/dark contrast pairs are >= 4.5:1`)
