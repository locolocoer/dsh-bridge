// Emulates the production nginx path-prefix route (https://host/dsh-pocket/)
// with a tiny local reverse proxy, then drives the real mobile UI through it.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { launchEdge, closeEdge, sleep } from './cdp.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const bridgeBase = 'http://127.0.0.1:47821'
const adminBase = 'http://127.0.0.1:47822'
const proxyPort = 48080
const proxyBase = `http://127.0.0.1:${proxyPort}`
const adminHeaders = { 'Content-Type': 'application/json', 'X-DSHP-Admin': '1' }

async function admin(pathname, options = {}) {
  const response = await fetch(adminBase + pathname, { ...options, headers: { ...adminHeaders, ...(options.headers || {}) } })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(`admin ${pathname}: ${response.status} ${JSON.stringify(body)}`)
  return body
}

const before = new Set((await admin('/api/admin/devices')).devices.map((d) => d.id))
const profile = path.join(root, '.edge-profile-prefix')
let page
let proxy
let failed = null

try {
  proxy = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://localhost')
    if (url.pathname === '/dsh-pocket') {
      res.writeHead(301, { Location: '/dsh-pocket/m/' })
      res.end()
      return
    }
    if (!url.pathname.startsWith('/dsh-pocket/')) {
      // Simulate the existing app that owns the domain root.
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ existingApp: true, path: url.pathname }))
      return
    }
    const targetPath = url.pathname.slice('/dsh-pocket'.length) + url.search
    const upstream = http.request({
      host: '127.0.0.1', port: 47821, path: targetPath, method: req.method,
      headers: { ...req.headers, host: '127.0.0.1:47821' },
    }, (upstreamResponse) => {
      res.writeHead(upstreamResponse.statusCode || 502, upstreamResponse.headers)
      upstreamResponse.pipe(res)
    })
    upstream.on('error', () => {
      if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'text/plain' })
      res.end('bad gateway')
    })
    req.pipe(upstream)
  })
  await new Promise((resolve, reject) => {
    proxy.once('error', reject)
    proxy.listen(proxyPort, '127.0.0.1', resolve)
  })

  const existing = await (await fetch(`${proxyBase}/api/trpc/ping`)).json()
  if (existing.existingApp !== true) throw new Error('root app route was unexpectedly intercepted')

  page = await launchEdge({ port: 9351, profile })
  await page.setupMobile()
  const pair = await admin('/api/admin/pair-code', { method: 'POST', body: '{}' })
  await page.navigate(`${proxyBase}/dsh-pocket/m/#pair=${encodeURIComponent(pair.code)}`, 300)
  await page.waitFor("!document.querySelector('#listView').hidden", { timeout: 25000 })
  await page.waitFor("document.querySelectorAll('.session-card').length > 0", { timeout: 30000 })
  const config = await page.evaluate("JSON.parse(localStorage.getItem('dshpocket.config.v1'))")
  console.log('paired via prefixed HTTPS-style URL; stored baseUrl:', config.baseUrl)
  if (config.baseUrl !== `${proxyBase}/dsh-pocket`) throw new Error(`wrong stored baseUrl: ${config.baseUrl}`)

  const manifest = await (await fetch(`${proxyBase}/dsh-pocket/m/manifest.webmanifest`)).json()
  console.log('manifest start_url/scope:', manifest.start_url, manifest.scope)
  if (manifest.start_url !== './' || manifest.scope !== './') throw new Error('manifest is not prefix-relative')

  const target = await page.evaluate("(() => { const el=[...document.querySelectorAll('.session-card')].find(c=>c.querySelector('.session-title').textContent.includes('DSH Pocket 连接测试')); return el ? el.dataset.sessionId : null })()")
  if (!target) throw new Error('test session card not found')
  await page.evaluate(`document.querySelector('[data-session-id="${target}"]').click()`)
  await page.waitFor("!document.querySelector('#chatView').hidden", { timeout: 10000 })
  await page.waitFor("[...document.querySelectorAll('.assistant-card')].some(el => el.innerText.includes('pocket-ok'))", { timeout: 25000 })
  console.log('conversation loaded through path prefix:', await page.text('#chatTitle'), '| path:', await page.evaluate('location.pathname'))
  await page.waitFor("document.querySelector('#settingsBtn') !== null", { timeout: 1000 }).catch(() => {})
  console.log('JS exceptions:', JSON.stringify(page.errors))
  console.log('console errors:', JSON.stringify(page.consoleErrors))
  if (page.errors.length || page.consoleErrors.length) throw new Error('browser errors during path-prefix flow')
} catch (error) {
  failed = error
  console.error('PATH PREFIX FLOW FAILED:', error.stack || error)
  try { console.error('page text:', (await page.text('#app')).slice(0, 1500)) } catch {}
  try { console.error('JS exceptions:', JSON.stringify(page?.errors)) } catch {}
  try { console.error('console errors:', JSON.stringify(page?.consoleErrors)) } catch {}
} finally {
  try { await closeEdge(page) } catch {}
  try { fs.rmSync(profile, { recursive: true, force: true }) } catch {}
  try { await new Promise((resolve) => proxy ? proxy.close(resolve) : resolve()) } catch {}
  try {
    for (const device of (await admin('/api/admin/devices')).devices) {
      if (!before.has(device.id)) {
        await admin('/api/admin/revoke', { method: 'POST', body: JSON.stringify({ deviceId: device.id }) })
        console.log('revoked test device', device.name, device.id)
      }
    }
  } catch (error) { console.error('cleanup revoke failed:', error.message) }
}
if (failed) process.exit(1)
