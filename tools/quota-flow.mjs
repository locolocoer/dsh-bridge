// End-to-end phone settings quota flow using an isolated test Bridge and a
// fake DeepSeek account service (no production DSH or platform credentials used).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Bridge } from '../plugin/src/bridge.js'
import { launchEdge, closeEdge, sleep } from './cdp.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const screenshots = path.join(root, 'screenshots')
const profile = path.join(root, '.edge-profile-quota')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-pocket-quota-ui-'))
let purchasedBalance = '12.345'
let bonusBalance = '3.50'
let walletCurrency = 'CNY'
let balanceCalls = 0
let signedIn = true
const deepseekAccount = {
  async getState() {
    return {
      status: signedIn ? 'credential-stored' : 'signed-out',
      links: {
        usageUrl: 'https://platform.deepseek.com/usage',
        topUpUrl: 'https://platform.deepseek.com/top_up',
      },
      attempt: null,
    }
  },
  async getBalance() {
    balanceCalls += 1
    return {
      status: 'ready',
      value: [{ currency: walletCurrency, balance: purchasedBalance }],
      bonusWallets: [{ currency: 'CNY', balance: bonusBalance }],
    }
  },
  async getProfile() {
    return { status: 'ready', value: { id: 'user-1', name: '测试账号', contact: '138****0000' } }
  },
}
const fakeController = {
  async list() { return { items: [] } },
  async state() { return { running: false, active: false, pendingInput: [], queue: [], cursor: 0 } },
  async events() { return { records: [], hasMore: false, cursor: 0 } },
}
const port = 48891
const adminPort = 48892
const base = `http://127.0.0.1:${port}`
const adminBase = `http://127.0.0.1:${adminPort}`
let bridge
let page
let failure = null

function check(condition, label) {
  if (!condition) throw new Error(`check failed: ${label}`)
  console.log(`ok  ${label}`)
}
async function waitUntil(predicate, timeout = 3000) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    if (predicate()) return
    await sleep(20)
  }
  throw new Error('waitUntil timed out')
}

try {
  bridge = new Bridge({
    controller: fakeController,
    deepseekAccount,
    config: { port, adminPort, stateDir: path.join(tmp, 'state'), serverName: 'Quota UI PC', host: '127.0.0.1' },
    rootDir: path.join(root, 'plugin'),
    version: '1.2.2-test',
    dshVersion: '0.3.0-test',
  })
  await bridge.start()
  const pair = await (await fetch(adminBase + '/api/admin/pair-code', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DSHP-Admin': '1' }, body: '{}' })).json()
  page = await launchEdge({ port: 9391, profile })
  await page.setupMobile()
  await page.navigate(`${base}/m/#pair=${encodeURIComponent(pair.code)}`, 300)
  await page.waitFor("!document.querySelector('#listView').hidden", { timeout: 20000 })
  await page.waitFor("!document.querySelector('#toast').classList.contains('is-visible')", { timeout: 7000 })
  await page.click('#settingsBtn')
  await page.waitFor("!document.getElementById('settingsSheet').hidden", { timeout: 5000 })
  await page.waitFor("document.getElementById('quotaAccountName').textContent === '测试账号'", { timeout: 15000 })

  const quota = await page.evaluate("(() => { const card = document.getElementById('quotaCard'); const refresh = document.getElementById('quotaRefreshBtn').getBoundingClientRect(); return { name: document.getElementById('quotaAccountName').textContent, meta: document.getElementById('quotaAccountMeta').textContent, balance: document.getElementById('quotaBalance').textContent, bonus: document.getElementById('quotaBonus').textContent, note: document.getElementById('quotaNote').textContent, actionsHidden: document.getElementById('quotaActions').hidden, usage: document.getElementById('quotaUsageLink').getAttribute('href'), topup: document.getElementById('quotaTopUpLink').getAttribute('href'), refreshW: Math.round(refresh.width), refreshH: Math.round(refresh.height), refreshLabel: document.getElementById('quotaRefreshBtn').getAttribute('aria-label'), cardText: card.innerText } })()")
  console.log('quota card:', JSON.stringify(quota))
  check(quota.name === '测试账号' && quota.meta === '138****0000', 'settings shows the signed-in DeepSeek account name and masked contact')
  check(quota.balance === '¥12.34' && quota.bonus === '¥3.50', 'purchased and bonus balances are formatted with currency and two decimal places')
  check(!quota.actionsHidden && quota.usage === 'https://platform.deepseek.com/usage' && quota.topup === 'https://platform.deepseek.com/top_up', 'usage and top-up links come from DSH account state')
  check(quota.refreshW >= 44 && quota.refreshH >= 44 && quota.refreshLabel, 'quota refresh button is 44×44 with an accessible label')
  await sleep(200)
  await page.screenshot(path.join(screenshots, '23-quota-settings.png'))
  console.log('screenshot 23-quota-settings.png')

  const callsBefore = balanceCalls
  purchasedBalance = '88.80'
  await page.click('#quotaRefreshBtn')
  await page.waitFor("document.getElementById('quotaBalance').textContent.startsWith('¥88.80')", { timeout: 12000 })
  check(balanceCalls > callsBefore, 'tapping refresh re-reads the balance from the DSH account service')
  await page.waitFor("!document.getElementById('quotaRefreshBtn').disabled", { timeout: 8000 })

  walletCurrency = 'USD'
  purchasedBalance = '0.004'
  await page.click('#quotaRefreshBtn')
  await page.waitFor("document.getElementById('quotaBalance').textContent === '<$0.01'", { timeout: 12000 })
  check(true, 'sub-cent USD balance uses the same <$0.01 display rule as DSH')

  signedIn = false
  await page.click('#quotaRefreshBtn')
  await page.waitFor("document.getElementById('quotaAccountName').textContent === '未登录 DeepSeek 账号'", { timeout: 12000 })
  check(await page.evaluate("document.getElementById('quotaActions').hidden && document.getElementById('quotaBalance').textContent === '—'"), 'signed-out state shows guidance instead of wallet values or links')

  console.log('JS exceptions:', JSON.stringify(page.errors))
  console.log('console errors:', JSON.stringify(page.consoleErrors))
  if (page.errors.length || page.consoleErrors.length) throw new Error('browser errors during quota flow')
  console.log('\nQUOTA FLOW PASSED')
} catch (error) {
  failure = error
  console.error('QUOTA FLOW FAILED:', error.stack || error)
  try { console.error('page text:', (await page.text('#app')).slice(0, 2200)) } catch {}
  try { console.error('JS exceptions:', JSON.stringify(page?.errors)) } catch {}
  try { console.error('console errors:', JSON.stringify(page?.consoleErrors)) } catch {}
} finally {
  try { if (page) await closeEdge(page) } catch {}
  try { fs.rmSync(profile, { recursive: true, force: true }) } catch {}
  try { await bridge?.close() } catch {}
  try { fs.rmSync(tmp, { recursive: true, force: true }) } catch {}
}
if (failure) process.exit(1)
