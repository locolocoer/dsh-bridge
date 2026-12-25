import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { launchEdge, closeEdge, sleep } from './cdp.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const adminBase = process.env.DSH_POCKET_ADMIN_URL || 'http://127.0.0.1:47822'
const page = await launchEdge({ port: 9343, profile: path.join(root, '.edge-profile-pair') })
let failed = null
try {
  await page.setupDesktop({ width: 1440, height: 1060, dpr: 1 })
  await page.navigate(`${adminBase}/pair`, 800)
  await page.waitFor("document.querySelector('#qrBox svg') && document.querySelector('#pairCode').textContent.includes('-')", { timeout: 10000 })
  await page.waitFor("document.querySelector('#qrExpired').hidden === true", { timeout: 8000 })
  const code = await page.text('#pairCode')
  const caption = await page.text('#qrCaption')
  console.log('pair page loaded, code', code, '| caption:', caption)
  console.log('QR svg present:', await page.evaluate("Boolean(document.querySelector('#qrBox svg'))"), '| devices:', (await page.text('#deviceList')).replace(/\n+/g, ' | ').slice(0, 150))
  console.log('server facts:', await page.text('#serverName'), await page.text('#dshVersion'), '| state dir:', await page.text('#stateDir'))
  await page.screenshot(path.join(root, 'screenshots', '00-pair-center.png'), { fullPage: true })
  await page.click('.mode-tab[data-mode="web"]')
  await sleep(150)
  console.log('web mode caption:', await page.text('#qrCaption'), '| link:', (await page.text('#pairLink')).slice(0, 100))
  await page.click('.mode-tab[data-mode="app"]')
  await sleep(100)
  await page.click('#refreshCode')
  await page.waitFor(`document.querySelector('#pairCode').textContent !== ${JSON.stringify(code)}`, { timeout: 10000 })
  console.log('code refreshed:', code, '->', await page.text('#pairCode'))
  console.log('errors:', JSON.stringify(page.errors), JSON.stringify(page.consoleErrors))
} catch (error) {
  failed = error
  console.error('PAIR PAGE FAILED:', error.stack || error)
  try { await page.screenshot(path.join(root, 'screenshots', '99-pair-failure.png'), { fullPage: true }) } catch {}
  try { console.error('body:', (await page.text('body')).slice(0, 1200)) } catch {}
} finally {
  await closeEdge(page)
}
if (failed) process.exit(1)
