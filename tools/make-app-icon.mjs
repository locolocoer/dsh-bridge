import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { launchEdge, closeEdge, sleep } from './cdp.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const profile = path.join(root, '.edge-profile-icon')
const output = path.join(root, 'ios', 'DSHPocket', 'Assets.xcassets', 'AppIcon.appiconset', 'AppIcon-1024.png')
const page = await launchEdge({ port: 9345, profile })
try {
  await page.setupDesktop({ width: 1024, height: 1024, dpr: 1 })
  const svg = fs.readFileSync(path.join(root, 'plugin', 'public', 'icon.svg'), 'utf8')
    .replace('<rect width="256" height="256" rx="60"', '<rect width="256" height="256"')
  const data = Buffer.from(svg, 'utf8').toString('base64')
  const html = [
    '<!doctype html><html><head><meta charset="utf-8"><style>',
    'html,body{margin:0;width:1024px;height:1024px;overflow:hidden;background:#143f37}',
    'img{display:block;width:1024px;height:1024px}',
    '</style></head><body>',
    '<img id="icon" src="data:image/svg+xml;base64,' + data + '" width="1024" height="1024" alt="">',
    '</body></html>',
  ].join('')
  await page.navigate('data:text/html;charset=utf-8,' + encodeURIComponent(html), 200)
  await page.waitFor("document.querySelector('#icon') && document.querySelector('#icon').complete && document.querySelector('#icon').naturalWidth > 0", { timeout: 10000 })
  await sleep(150)
  await page.screenshot(output)
  const header = fs.readFileSync(output)
  const width = header.readUInt32BE(16)
  const height = header.readUInt32BE(20)
  if (width !== 1024 || height !== 1024) throw new Error(`Unexpected icon size: ${width}x${height}`)
  console.log(`Generated ${output} (${width}x${height}, ${header.length} bytes)`)
  if (page.errors.length || page.consoleErrors.length) {
    throw new Error(`Icon render errors: ${JSON.stringify([...page.errors, ...page.consoleErrors])}`)
  }
} finally {
  await closeEdge(page)
  try { fs.rmSync(profile, { recursive: true, force: true }) } catch {}
}
