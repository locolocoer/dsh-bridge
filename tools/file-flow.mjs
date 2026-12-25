import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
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
const page = await launchEdge({
  port: 9341,
  profile: path.join(root, '.edge-profile-file'),
  args: ['--disable-web-security', '--allow-file-access-from-files', '--disable-features=IsolateOrigins,site-per-process'],
})
let failed = null
try {
  await page.setupMobile()
  const fileUrl = pathToFileURL(path.join(root, 'plugin', 'public', 'index.html')).href
  await page.navigate(fileUrl, 600)
  await page.waitFor("!document.querySelector('#connectView').hidden", { timeout: 10000 })
  console.log('file shell loaded; server field:', JSON.stringify(await page.evaluate("document.querySelector('#serverUrlInput').value")))
  const pair = await admin('/api/admin/pair-code', { method: 'POST', body: '{}' })
  const deepLink = pair.urls[0].appLink
  console.log('deep link target:', pair.urls[0].url)
  await page.evaluate(`window.__dshPocketDeliverPairLink(${JSON.stringify(deepLink)})`)
  await page.waitFor("!document.querySelector('#listView').hidden", { timeout: 25000 })
  await page.waitFor("document.querySelectorAll('.session-card').length > 0", { timeout: 30000 })
  console.log('paired via native-style deep link; cards:', await page.evaluate("document.querySelectorAll('.session-card').length"))
  await sleep(700)
  await page.screenshot(path.join(root, 'screenshots', '10-android-file-shell.png'))

  const target = await page.evaluate("(() => { const cards=[...document.querySelectorAll('.session-card')]; const el=cards.find(c=>c.querySelector('.session-title').textContent.includes('DSH Pocket 连接测试')); if(!el)return null; return {id:el.dataset.sessionId,title:el.querySelector('.session-title').textContent}; })()")
  if (!target) throw new Error('test session card not found')
  console.log('opening:', JSON.stringify(target))
  await page.evaluate(`document.querySelector('[data-session-id="${target.id}"]').click()`)
  await page.waitFor("!document.querySelector('#chatView').hidden", { timeout: 10000 })
  await page.waitFor("[...document.querySelectorAll('.assistant-card')].some(el => el.innerText.includes('pocket-ok'))", { timeout: 25000 })
  console.log('loaded real conversation; messages:', await page.evaluate("document.querySelectorAll('.msg-row').length"), 'title:', await page.text('#chatTitle'))

  // Composer draft + enabling the send control (no extra model call in this check).
  await page.fill('#composerInput', '草稿测试')
  console.log('send enabled with draft:', await page.evaluate("!document.querySelector('#sendBtn').disabled"))
  await page.fill('#composerInput', '')
  console.log('send disabled when empty:', await page.evaluate("document.querySelector('#sendBtn').disabled"))

  // Markdown renderer smoke test inside the actual WebView bundle.
  const mdHtml = await page.evaluate("window.DSHPocketMarkdown.render('## 标题\\n\\n- 第一项 **重点**\\n- 第二项 `code`\\n\\n```js\\nconsole.log(1)\\n```')")
  console.log('markdown html:', mdHtml.slice(0, 280).replace(/\n/g, ' '))
  if (!mdHtml.includes('<h3>') || !mdHtml.includes('<strong>重点</strong>') || !mdHtml.includes('code-block')) throw new Error('markdown renderer output incomplete')

  // Hardware back when a sheet is open closes the sheet first.
  await page.click('#settingsBtn')
  await page.waitFor("!document.querySelector('#settingsSheet').hidden")
  const handled1 = await page.evaluate("window.__dshPocketHandleBack()")
  await sleep(120)
  const sheetClosed = await page.evaluate("document.querySelector('#settingsSheet').hidden")
  console.log('back closes sheet:', handled1, sheetClosed)
  if (!handled1 || !sheetClosed) throw new Error('back did not close sheet')

  // Hardware back in a conversation returns to the session list.
  await page.evaluate("window.__dshPocketHandleBack()")
  await page.waitFor("!document.querySelector('#listView').hidden", { timeout: 5000 })
  console.log('back returned to list:', await page.evaluate("location.hash"))

  // Disconnect clears the local pairing and shows the connect view again.
  await page.click('#settingsBtn')
  await page.waitFor("!document.querySelector('#settingsSheet').hidden")
  await page.evaluate("window.confirm = () => true")
  await page.click('#disconnectBtn')
  await page.waitFor("!document.querySelector('#connectView').hidden", { timeout: 5000 })
  console.log('disconnect -> connect view; stored config:', await page.evaluate("localStorage.getItem('dshpocket.config.v1')"))
  if (await page.evaluate("localStorage.getItem('dshpocket.config.v1')") !== null) throw new Error('config was not cleared')

  console.log('JS exceptions:', JSON.stringify(page.errors))
  console.log('console errors:', JSON.stringify(page.consoleErrors))
} catch (error) {
  failed = error
  console.error('FILE FLOW FAILED:', error.stack || error)
  try { await page.screenshot(path.join(root, 'screenshots', '99-file-flow-failure.png')) } catch {}
  try { console.error('body text:', (await page.text('#app')).slice(0, 2000)) } catch {}
  try { console.error('JS exceptions:', JSON.stringify(page.errors)) } catch {}
  try { console.error('console errors:', JSON.stringify(page.consoleErrors)) } catch {}
} finally {
  await closeEdge(page)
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
