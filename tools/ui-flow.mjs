import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { launchEdge, closeEdge, sleep } from './cdp.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const base = process.env.DSH_POCKET_URL || 'http://127.0.0.1:47821'
const adminBase = process.env.DSH_POCKET_ADMIN_URL || 'http://127.0.0.1:47822'
const screenshots = path.join(root, 'screenshots')
fs.mkdirSync(screenshots, { recursive: true })

async function admin(pathname, options = {}) {
  const response = await fetch(adminBase + pathname, {
    ...options,
    headers: { 'Content-Type': 'application/json', 'X-DSHP-Admin': '1', ...(options.headers || {}) },
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(`admin ${pathname}: ${response.status} ${JSON.stringify(body)}`)
  return body
}

async function shot(page, name) {
  await page.screenshot(path.join(screenshots, name))
  console.log(`screenshot ${name}`)
}

function logStep(name) { console.log(`\n== ${name} ==`) }

const devicesBefore = new Set((await admin('/api/admin/devices')).devices.map((device) => device.id))
const page = await launchEdge({ port: 9339, profile: path.join(root, '.edge-profile-flow') })
let createdSessionId = ''
let failure = null

try {
  await page.setupMobile()
  logStep('pair through web link')
  const pair = await admin('/api/admin/pair-code', { method: 'POST', body: '{}' })
  console.log('pair code issued, expires in', Math.round((pair.expiresAt - Date.now()) / 1000), 's; URLs:', pair.urls.map((item) => item.url).join(', '))
  await page.navigate(`${base}/m/#pair=${encodeURIComponent(pair.code)}`, 300)
  await page.waitFor("!document.querySelector('#listView').hidden", { timeout: 20000 })
  await page.waitFor("document.querySelectorAll('.session-card').length > 0", { timeout: 30000 })
  await sleep(3000)
  await shot(page, '02-sessions.png')
  console.log('cards', await page.evaluate("document.querySelectorAll('.session-card').length"))
  console.log('first cards', JSON.stringify(await page.evaluate("[...document.querySelectorAll('.session-card')].slice(0,4).map(el => ({title: el.querySelector('.session-title').textContent, preview: el.querySelector('.session-preview').textContent, workspace: el.closest('.workspace-group').querySelector('.workspace-name').textContent, time: el.querySelector('.session-time').textContent}))"), null, 2))
  console.log('summary', await page.text('#runSummary'))

  logStep('search and filter')
  await page.fill('#searchInput', '手机应用')
  await sleep(200)
  console.log('filtered cards by search:', await page.evaluate("document.querySelectorAll('.session-card').length"))
  await page.click('#clearSearchBtn')
  await page.click('.filter-chip[data-filter="running"]')
  await sleep(250)
  console.log('running cards:', await page.evaluate("document.querySelectorAll('.session-card').length"), 'summary:', await page.text('#runSummary'))
  await page.click('.filter-chip[data-filter="all"]')
  await sleep(200)

  logStep('new conversation sheet')
  await page.click('#newSessionBtn')
  await page.waitFor("!document.querySelector('#newSheet').hidden")
  await sleep(420)
  await shot(page, '03-new-session.png')
  console.log('projects:', JSON.stringify(await page.evaluate("[...document.querySelectorAll('#newProjectList .project-option')].map(el => ({name: el.querySelector('.project-copy strong').textContent, selected: el.classList.contains('is-selected')}))")))
  await page.click('#newCreateBtn')
  await page.waitFor("!document.querySelector('#chatView').hidden", { timeout: 30000 })
  await page.waitFor("location.hash.startsWith('#/session/')", { timeout: 10000 })
  createdSessionId = await page.evaluate("decodeURIComponent(location.hash.slice('#/session/'.length))")
  console.log('created session:', createdSessionId)
  await page.waitFor("Boolean(document.querySelector('.chat-empty, .assistant-card, .user-bubble, [data-chat-action=retry]'))", { timeout: 30000 })
  await sleep(500)
  await shot(page, '04-new-chat-empty.png')
  console.log('chat title:', await page.text('#chatTitle'), '| sub:', await page.text('#chatSubText'))
  console.log('chat empty visible:', await page.evaluate("Boolean(document.querySelector('.chat-empty'))"))

  logStep('send a real message through the UI')
  const message = 'DSH Pocket 连接测试：请只回复 pocket-ok，不要调用工具。'
  await page.fill('#composerInput', message)
  console.log('send disabled?', await page.evaluate("document.querySelector('#sendBtn').disabled"))
  await page.click('#sendBtn')
  await page.waitFor("document.querySelectorAll('.user-bubble').length > 0", { timeout: 15000 })
  await sleep(450)
  await shot(page, '05-chat-sending.png')
  console.log('after send: hash', await page.evaluate('location.hash'), 'input empty?', await page.evaluate("document.querySelector('#composerInput').value === ''"), 'user bubbles:', await page.evaluate("document.querySelectorAll('.user-bubble').length"))
  let replySeen = false
  const deadline = Date.now() + 120000
  let capturedRunning = false
  while (Date.now() < deadline) {
    const state = await page.evaluate("({reply: [...document.querySelectorAll('.assistant-card')].map(el => el.innerText).join('\\n'), typing: Boolean(document.querySelector('.typing-row')), sub: document.querySelector('#chatSubText')?.textContent, pending: document.querySelectorAll('.user-bubble.is-pending').length, stopHidden: document.querySelector('#stopBtn').hidden})")
    if (!capturedRunning && (state.typing || state.sub.includes('正在'))) {
      capturedRunning = true
      await sleep(140)
      await shot(page, '06-chat-running.png')
    }
    if (state.reply.includes('pocket-ok')) { replySeen = true; break }
    await sleep(800)
  }
  await sleep(900)
  await shot(page, '07-chat-reply.png')
  console.log('reply seen:', replySeen, 'typing now:', await page.evaluate("Boolean(document.querySelector('.typing-row'))"), 'sub:', await page.text('#chatSubText'))
  console.log('assistant texts:', JSON.stringify(await page.evaluate("[...document.querySelectorAll('.assistant-card')].map(el => el.innerText.slice(0,300))")))
  console.log('user bubbles:', JSON.stringify(await page.evaluate("[...document.querySelectorAll('.user-bubble')].map(el => el.innerText.slice(0,140))")))
  if (!replySeen) throw new Error('assistant reply not observed in 120 seconds')

  logStep('back to list and inspect updated session')
  await page.click('#chatBackBtn')
  await page.waitFor("!document.querySelector('#listView').hidden", { timeout: 10000 })
  await sleep(1200)
  await shot(page, '08-sessions-after.png')
  console.log('top card:', JSON.stringify(await page.evaluate("(() => { const el=document.querySelector('.session-card'); return el ? {id:el.dataset.sessionId,title:el.querySelector('.session-title').textContent,preview:el.querySelector('.session-preview').textContent,meta:el.querySelector('.session-meta').innerText} : null })()")))
  console.log('session at top?', await page.evaluate("document.querySelector('.session-card')?.dataset.sessionId === " + JSON.stringify(createdSessionId)))

  logStep('settings sheet')
  await page.click('#settingsBtn')
  await page.waitFor("!document.querySelector('#settingsSheet').hidden")
  await sleep(420)
  await shot(page, '09-settings.png')
  console.log('settings:', (await page.text('#settingsSheet')).replace(/\n+/g, ' | ').slice(0, 420))
  await page.click('#settingsCloseBtn')

  console.log('\nJS exceptions:', JSON.stringify(page.errors))
  console.log('console errors:', JSON.stringify(page.consoleErrors))
  console.log('warnings:', JSON.stringify(page.warnings.slice(0, 6)))
} catch (error) {
  failure = error
  console.error('\nFLOW FAILED:', error.stack || error)
  try { await shot(page, '99-flow-failure.png') } catch {}
  try { console.error('page text:', (await page.text('#app')).slice(0, 1800)) } catch {}
  try { console.error('JS exceptions:', JSON.stringify(page.errors)) } catch {}
  try { console.error('console errors:', JSON.stringify(page.consoleErrors)) } catch {}
} finally {
  await closeEdge(page)
  try {
    const devicesAfter = (await admin('/api/admin/devices')).devices
    for (const device of devicesAfter) {
      if (!devicesBefore.has(device.id)) {
        await admin('/api/admin/revoke', { method: 'POST', body: JSON.stringify({ deviceId: device.id }) })
        console.log('revoked test device', device.name, device.id)
      }
    }
  } catch (error) { console.error('cleanup revoke failed:', error.message) }
}

if (failure) process.exit(1)
