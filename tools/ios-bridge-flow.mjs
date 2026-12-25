// Verifies the Promise-style native bridge contract used by the iOS WKWebView shell.
// Runs the real mobile web app in headless Edge with a mocked window.DSHPocket.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { launchEdge, closeEdge, sleep } from './cdp.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const base = 'http://127.0.0.1:47821'
const adminBase = 'http://127.0.0.1:47822'
const adminHeaders = { 'Content-Type': 'application/json', 'X-DSHP-Admin': '1' }

async function admin(pathname, options = {}) {
  const response = await fetch(adminBase + pathname, { ...options, headers: { ...adminHeaders, ...(options.headers || {}) } })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(`admin ${pathname}: ${response.status} ${JSON.stringify(body)}`)
  return body
}

const before = new Set((await admin('/api/admin/devices')).devices.map((d) => d.id))
const profile = path.join(root, '.edge-profile-iosjs')
const page = await launchEdge({ port: 9347, profile })
let failed = null
try {
  await page.setupMobile({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' })
  await page.navigate(`${base}/m/`, 500)
  await page.waitFor("!document.querySelector('#connectView').hidden", { timeout: 10000 })
  const pair = await admin('/api/admin/pair-code', { method: 'POST', body: '{}' })
  const deepLink = `dshpocket://pair?url=${encodeURIComponent(base)}&code=${encodeURIComponent(pair.code)}`
  await page.evaluate(`(() => {
    window.__mockCopied = '';
    window.DSHPocket = {
      platform: 'ios-preview',
      getDeviceName: () => 'Test iPhone',
      readClipboardText: () => Promise.resolve(${JSON.stringify(deepLink)}),
      copyText: (text) => { window.__mockCopied = String(text); return Promise.resolve(true); },
    };
  })()`)
  await page.click('#importLinkBtn')
  await page.waitFor("!document.querySelector('#listView').hidden", { timeout: 25000 })
  await page.waitFor("document.querySelectorAll('.session-card').length > 0", { timeout: 30000 })
  console.log('Promise clipboard import paired successfully; server device name:', await page.evaluate("JSON.parse(localStorage.getItem('dshpocket.config.v1')).device.name"))
  await page.click('#settingsBtn')
  await page.waitFor("!document.querySelector('#settingsSheet').hidden")
  console.log('settings device line:', await page.text('#settingsDeviceName'))
  await page.click('#settingsCloseBtn')

  const target = await page.evaluate("(() => { const el=[...document.querySelectorAll('.session-card')].find(c=>c.querySelector('.session-title').textContent.includes('DSH Pocket 连接测试')); return el ? el.dataset.sessionId : null })()")
  if (!target) throw new Error('test session card not found')
  await page.evaluate(`document.querySelector('[data-session-id="${target}"]').click()`)
  await page.waitFor("[...document.querySelectorAll('.assistant-card')].some(el => el.innerText.includes('pocket-ok'))", { timeout: 25000 })

  // Inject an ephemeral code block into the rendered message, then exercise the
  // delegated copy handler through the Promise-returning native bridge.
  await page.evaluate(`(() => {
    const host = document.querySelector('.assistant-card');
    const block = document.createElement('div');
    block.className = 'code-block';
    block.innerHTML = '<div class="code-head"><span>swift</span><button type="button" class="copy-code" data-copy-code>复制</button></div><pre><code>print("iphone-ok")</code></pre>';
    host.appendChild(block);
  })()`)
  await page.click('.code-block [data-copy-code]')
  await sleep(250)
  console.log('Promise copyText result:', JSON.stringify(await page.evaluate('window.__mockCopied')), '| toast:', await page.text('#toast'))
  if ((await page.evaluate('window.__mockCopied')) !== 'print("iphone-ok")') throw new Error('Promise copyText was not awaited correctly')
  console.log('JS exceptions:', JSON.stringify(page.errors))
  console.log('console errors:', JSON.stringify(page.consoleErrors))
} catch (error) {
  failed = error
  console.error('IOS BRIDGE FLOW FAILED:', error.stack || error)
  try { console.error('page text:', (await page.text('#app')).slice(0, 1600)) } catch {}
  try { console.error('JS exceptions:', JSON.stringify(page.errors)) } catch {}
  try { console.error('console errors:', JSON.stringify(page.consoleErrors)) } catch {}
} finally {
  await closeEdge(page)
  try { fs.rmSync(profile, { recursive: true, force: true }) } catch {}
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
