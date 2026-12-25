// HIG audit against the real bridge in a mobile viewport.
// Checks viewport zoom, semantic color themes, measured contrast (static
// palette test is tools/check-contrast.mjs), minimum text size, touch-target
// sizes, accessible names, theme switching/persistence and system appearance.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { launchEdge, closeEdge, sleep } from './cdp.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const base = process.env.DSH_POCKET_URL || 'http://127.0.0.1:47821'
const adminBase = process.env.DSH_POCKET_ADMIN_URL || 'http://127.0.0.1:47822'
const screenshots = path.join(root, 'screenshots')
const profile = path.join(root, '.edge-profile-hig')
const adminHeaders = { 'Content-Type': 'application/json', 'X-DSHP-Admin': '1' }

async function admin(pathname, options = {}) {
  const response = await fetch(adminBase + pathname, { ...options, headers: { ...adminHeaders, ...(options.headers || {}) } })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(`admin ${pathname}: ${response.status} ${JSON.stringify(body)}`)
  return body
}
function check(condition, label) {
  if (!condition) throw new Error(`HIG check failed: ${label}`)
  console.log(`ok  ${label}`)
}

const devicesBefore = new Set((await admin('/api/admin/devices')).devices.map((device) => device.id))
let page
let failure = null
try {
  fs.mkdirSync(screenshots, { recursive: true })
  page = await launchEdge({ port: 9362, profile })
  await page.setupMobile()
  const pair = await admin('/api/admin/pair-code', { method: 'POST', body: '{}' })
  await page.navigate(`${base}/m/#pair=${encodeURIComponent(pair.code)}`, 300)
  await page.waitFor("!document.querySelector('#listView').hidden", { timeout: 20000 })
  await page.waitFor("document.querySelectorAll('.workspace-group').length > 0", { timeout: 30000 })
  await page.waitFor("!document.querySelector('#toast').classList.contains('is-visible')", { timeout: 5000 })
  await sleep(250)

  const meta = await page.evaluate("({ viewport: document.querySelector('meta[name=viewport]').content, scheme: document.querySelector('meta[name=color-scheme]').content, theme: document.documentElement.dataset.theme, bodyFont: parseFloat(getComputedStyle(document.body).fontSize), bg: getComputedStyle(document.body).backgroundColor })")
  check(!/maximum-scale\s*=\s*1|user-scalable\s*=\s*no/i.test(meta.viewport), 'pinch zoom is not disabled by the viewport meta')
  check(/light/.test(meta.scheme) && /dark/.test(meta.scheme), 'meta color-scheme declares both light and dark')
  check(meta.theme === 'light' || meta.theme === 'dark', 'an explicit resolved theme is applied to <html>')
  check(meta.bodyFont >= 17, `body text is at least 17px (${meta.bodyFont}px)`)
  check(meta.bg === 'rgb(242, 242, 247)', `light grouped background renders as system grouped gray (${meta.bg})`)

  const fontSizes = await page.evaluate("[...document.querySelectorAll('.session-title,.session-preview,.session-time,.workspace-name,.workspace-path,.workspace-count,.workspace-running,.run-summary,.filter-chip,.search-shell input')].map((el) => ({ cls: el.className || el.id, px: parseFloat(getComputedStyle(el).fontSize) }))")
  const smallestFont = Math.min(...fontSizes.map((item) => item.px))
  check(smallestFont >= 11, `no visible mobile text is smaller than 11px (smallest ${smallestFont}px)`)

  async function auditButtons(label) {
    const buttons = await page.evaluate("[...document.querySelectorAll('button')].filter((el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden').map((el) => { const rect = el.getBoundingClientRect(); return { name: (el.getAttribute('aria-label') || el.getAttribute('title') || el.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 44), cls: String(el.className || el.id).slice(0, 40), w: Math.round(rect.width), h: Math.round(rect.height) } })")
    const tooSmall = buttons.filter((button) => button.h < 44 || button.w < 44)
    const unnamed = buttons.filter((button) => !button.name)
    console.log(label, 'buttons:', buttons.length, '| smallest:', Math.min(...buttons.map((b) => b.h)) + 'px high')
    check(buttons.length > 0, `${label}: visible controls found`)
    check(tooSmall.length === 0, `${label}: every visible button is at least 44×44 CSS px${tooSmall.length ? ' — ' + JSON.stringify(tooSmall) : ''}`)
    check(unnamed.length === 0, `${label}: every button has a visible label or aria-label`)
    return buttons
  }
  await auditButtons('session list')
  const inputs = await page.evaluate("[...document.querySelectorAll('input,textarea')].filter((el) => el.getClientRects().length > 0).map((el) => ({ hasLabel: Boolean(el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || (el.id && document.querySelector('label[for=\"' + el.id + '\"]'))), font: parseFloat(getComputedStyle(el).fontSize) }))")
  check(inputs.every((input) => input.hasLabel && input.font >= 16), 'visible inputs have labels and at least 16px text (no iOS focus zoom)')

  // Settings: audit sheet controls, then exercise explicit dark mode.
  await page.click('#settingsBtn')
  await page.waitFor("!document.querySelector('#settingsSheet').hidden")
  await sleep(350)
  await auditButtons('settings sheet')
  await page.click('[data-theme-preference="dark"]')
  await sleep(220)
  const darkState = await page.evaluate("({ theme: document.documentElement.dataset.theme, stored: JSON.parse(localStorage.getItem('dshpocket.theme.v1')), meta: document.querySelector('meta[name=theme-color]').content, bg: getComputedStyle(document.body).backgroundColor, text: getComputedStyle(document.querySelector('.session-title')).color, checked: document.querySelector('.theme-option[aria-checked=\"true\"]').dataset.themePreference, active: document.querySelector('.theme-option.is-active').dataset.themePreference })")
  check(darkState.theme === 'dark' && darkState.stored === 'dark' && darkState.checked === 'dark' && darkState.active === 'dark', 'Settings > 外观 switches to dark and persists the preference')
  check(darkState.bg === 'rgb(0, 0, 0)' && darkState.text === 'rgb(245, 245, 247)', `dark tokens apply to DOM (${darkState.bg} / ${darkState.text})`)
  check(darkState.meta.toLowerCase() === '#000000', 'theme-color meta follows the resolved dark background')
  await page.screenshot(path.join(screenshots, '11-settings-dark.png'))
  await page.click('#settingsCloseBtn')
  await page.waitFor("document.querySelector('#settingsSheet').hidden")
  await sleep(220)
  await page.screenshot(path.join(screenshots, '12-sessions-dark.png'))

  // Reopen, follow system, emulate system dark/light.
  await page.click('#settingsBtn')
  await page.waitFor("!document.querySelector('#settingsSheet').hidden")
  await page.click('[data-theme-preference="system"]')
  await sleep(160)
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] })
  await sleep(280)
  check((await page.evaluate("document.documentElement.dataset.theme")) === 'dark', '跟随系统 reacts to system dark appearance')
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })
  await sleep(280)
  check((await page.evaluate("document.documentElement.dataset.theme")) === 'light', '跟随系统 reacts to system light appearance')
  await page.click('[data-theme-preference="light"]')
  await sleep(180)
  const lightState = await page.evaluate("({ theme: document.documentElement.dataset.theme, stored: JSON.parse(localStorage.getItem('dshpocket.theme.v1')), bg: getComputedStyle(document.body).backgroundColor })")
  check(lightState.theme === 'light' && lightState.stored === 'light' && lightState.bg === 'rgb(242, 242, 247)', 'Settings > 外观 switches back to light')
  await page.send('Emulation.setEmulatedMedia', { features: [] })
  await page.click('#settingsCloseBtn')
  await page.waitFor("document.querySelector('#settingsSheet').hidden")
  await sleep(200)

  await auditButtons('session list (after theme switch)')
  // New-conversation sheet controls.
  await page.click('#newSessionBtn')
  await page.waitFor("!document.querySelector('#newSheet').hidden")
  await sleep(300)
  await auditButtons('new-conversation sheet')
  await page.click('#newSheetCloseBtn')
  await page.waitFor("document.querySelector('#newSheet').hidden")

  console.log('JS exceptions:', JSON.stringify(page.errors))
  console.log('console errors:', JSON.stringify(page.consoleErrors))
  if (page.errors.length || page.consoleErrors.length) throw new Error('browser errors during HIG audit')
  console.log('\nHIG AUDIT PASSED')
} catch (error) {
  failure = error
  console.error('HIG AUDIT FAILED:', error.stack || error)
  try { console.error('page text:', (await page.text('#app')).slice(0, 1400)) } catch {}
  try { console.error('JS exceptions:', JSON.stringify(page?.errors)) } catch {}
  try { console.error('console errors:', JSON.stringify(page?.consoleErrors)) } catch {}
} finally {
  try { if (page) await closeEdge(page) } catch {}
  try { fs.rmSync(profile, { recursive: true, force: true }) } catch {}
  try {
    for (const device of (await admin('/api/admin/devices')).devices) {
      if (!devicesBefore.has(device.id)) {
        await admin('/api/admin/revoke', { method: 'POST', body: JSON.stringify({ deviceId: device.id }) })
        console.log('revoked test device', device.name, device.id)
      }
    }
  } catch (error) { console.error('cleanup revoke failed:', error.message) }
}
if (failure) process.exit(1)
