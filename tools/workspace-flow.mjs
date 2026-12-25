// Validates the workspace-grouped session list in a real mobile viewport.
// It pairs a temporary device, checks grouping against /api/sessions, toggles
// collapse persistence, searches, and exercises the running filter.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { launchEdge, closeEdge, sleep } from './cdp.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const base = process.env.DSH_POCKET_URL || 'http://127.0.0.1:47821'
const adminBase = process.env.DSH_POCKET_ADMIN_URL || 'http://127.0.0.1:47822'
const screenshots = path.join(root, 'screenshots')
const profile = path.join(root, '.edge-profile-workspace')
const adminHeaders = { 'Content-Type': 'application/json', 'X-DSHP-Admin': '1' }

async function admin(pathname, options = {}) {
  const response = await fetch(adminBase + pathname, {
    ...options,
    headers: { ...adminHeaders, ...(options.headers || {}) },
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(`admin ${pathname}: ${response.status} ${JSON.stringify(body)}`)
  return body
}

function check(condition, label) {
  if (!condition) throw new Error(`check failed: ${label}`)
  console.log(`ok  ${label}`)
}

function workspaceKey(session) {
  const cwd = String(session.cwd || '').replace(/[\\/]+$/, '')
  if (cwd) {
    const normalized = cwd.replace(/\\/g, '/')
    return /^[A-Za-z]:\//.test(normalized) ? normalized.toLowerCase() : normalized
  }
  return 'workspace:' + (session.workspace || '默认工作区')
}

function expectedGroups(sessions) {
  const groups = new Map()
  for (const session of sessions) {
    const key = workspaceKey(session)
    if (!groups.has(key)) groups.set(key, { name: session.workspace || '默认工作区', count: 0, running: 0, latestAt: 0, sessions: [] })
    const group = groups.get(key)
    group.sessions.push(session)
    group.count += 1
    if (session.running) group.running += 1
    group.latestAt = Math.max(group.latestAt, Number(session.updatedAt) || 0)
  }
  return [...groups.values()].sort((a, b) => (b.latestAt - a.latestAt) || a.name.localeCompare(b.name))
}

const snapshot = () => page.evaluate("[...document.querySelectorAll('.workspace-group')].map((group) => ({ name: group.querySelector('.workspace-name').textContent, path: group.querySelector('.workspace-path')?.textContent || '', count: group.querySelectorAll('.session-card').length, badge: group.querySelector('.workspace-count').textContent, running: group.querySelectorAll('.session-card.is-running').length, expanded: group.querySelector('.workspace-head').getAttribute('aria-expanded'), hidden: group.querySelector('.workspace-sessions').hidden, key: group.querySelector('.workspace-head').dataset.workspaceToggle }))")

const devicesBefore = new Set((await admin('/api/admin/devices')).devices.map((device) => device.id))
let page
let failure = null
try {
  fs.mkdirSync(screenshots, { recursive: true })
  page = await launchEdge({ port: 9340, profile })
  await page.setupMobile()
  const pair = await admin('/api/admin/pair-code', { method: 'POST', body: '{}' })
  await page.navigate(`${base}/m/#pair=${encodeURIComponent(pair.code)}`, 300)
  await page.waitFor("!document.querySelector('#listView').hidden", { timeout: 20000 })
  await page.waitFor("document.querySelectorAll('.workspace-group').length > 0", { timeout: 30000 })
  await page.waitFor("!document.querySelector('#toast').classList.contains('is-visible')", { timeout: 5000 })
  await sleep(250)
  await page.screenshot(path.join(screenshots, '02-sessions.png'))
  console.log('screenshot 02-sessions.png')

  const sessionsPayload = await page.evaluate("(async () => { const config = JSON.parse(localStorage.getItem('dshpocket.config.v1')); const response = await fetch(config.baseUrl + '/api/sessions', { headers: { Authorization: 'Bearer ' + config.token }, cache: 'no-store' }); return response.json() })()")
  const sessions = sessionsPayload.sessions || []
  const expected = expectedGroups(sessions)
  const groups = await snapshot()
  console.log('workspace groups:', JSON.stringify(groups.map((group) => ({ name: group.name, count: group.count, running: group.running, expanded: group.expanded }))))
  check(groups.length > 1, 'sessions are split into multiple workspace groups')
  check(groups.length === expected.length, `workspace group count ${groups.length} == ${expected.length}`)
  check(groups.every((group, index) => group.name === expected[index].name), 'workspace groups follow DSH activity order and names')
  check(groups.every((group, index) => group.count === expected[index].count && group.badge === String(expected[index].count)), 'each workspace shows its exact session count')
  check(groups.every((group, index) => group.running === expected[index].running), 'each workspace shows running session count')
  check(groups.every((group) => group.path && group.expanded === 'true' && !group.hidden), 'workspace path and expanded header are rendered')
  check(await page.evaluate("document.querySelectorAll('#sessionList > .session-card').length === 0 && [...document.querySelectorAll('.session-card')].every((card) => card.closest('.workspace-group'))"), 'session cards only appear inside workspace groups')
  check(await page.evaluate("document.querySelectorAll('#sessionList > .workspace-group').length === document.querySelectorAll('.workspace-group').length"), 'session list is composed of workspace sections')
  console.log('summary:', await page.text('#runSummary'))

  // Collapse the first workspace and make sure the preference survives reload.
  const first = groups[0]
  await page.evaluate("document.querySelectorAll('.workspace-head')[0].click()")
  await sleep(250)
  const collapsed = await snapshot()
  await page.screenshot(path.join(screenshots, '10-workspaces.png'))
  console.log('screenshot 10-workspaces.png')
  check(collapsed[0].expanded === 'false' && collapsed[0].hidden === true, 'tapping a workspace header collapses that group')
  check(collapsed[0].count === first.count && collapsed[0].badge === String(first.count), 'collapsed header keeps its session count')
  check(JSON.parse(await page.evaluate("localStorage.getItem('dshpocket.collapsedWorkspaces.v1')"))[first.key] === true, 'collapsed state is persisted in localStorage')
  await page.send('Page.reload', { ignoreCache: true })
  await sleep(700)
  await page.waitFor("document.querySelectorAll('.workspace-group').length > 0", { timeout: 30000 })
  await sleep(500)
  const reloaded = await snapshot()
  check(reloaded[0].expanded === 'false' && reloaded[0].hidden === true, 'collapsed workspace stays collapsed after reload')
  await page.evaluate("document.querySelectorAll('.workspace-head')[0].click()")
  await sleep(250)
  check((await snapshot())[0].expanded === 'true', 'tapping again expands the workspace')

  // Search auto-expands collapsed groups and reports matched/total count.
  await page.evaluate("document.querySelectorAll('.workspace-head')[0].click()")
  await sleep(150)
  const firstTitle = await page.evaluate("document.querySelector('.session-card .session-title').textContent")
  const query = Array.from(firstTitle.replace(/\s+/g, ' ').trim()).slice(0, 8).join('')
  await page.fill('#searchInput', query)
  await sleep(320)
  const searched = await snapshot()
  check(searched.length > 0 && searched.every((group) => group.expanded === 'true' && !group.hidden), 'search expands groups that had been collapsed')
  check(searched.some((group) => group.badge.includes('/')), 'search shows matched/total counts per workspace')
  check(searched.every((group) => group.name && group.count > 0), 'search keeps workspace headings with only matching sessions')
  console.log('search query:', JSON.stringify(query), '| groups:', searched.length, '| cards:', searched.reduce((sum, group) => sum + group.count, 0))
  await page.click('#clearSearchBtn')
  await sleep(220)
  check((await snapshot()).length === expected.length, 'clearing search restores every workspace')

  // Running filter is scoped within workspaces.
  const expectedRunning = sessions.filter((session) => session.running).length
  await page.click('.filter-chip[data-filter="running"]')
  await sleep(300)
  const runningGroups = await snapshot()
  const runningCards = await page.evaluate("document.querySelectorAll('.session-card').length")
  const allRunning = await page.evaluate("[...document.querySelectorAll('.session-card')].every((card) => card.classList.contains('is-running'))")
  check(runningCards === expectedRunning, `running filter shows ${expectedRunning} running session(s)`)
  check(allRunning, 'running filter shows only running sessions')
  check(runningGroups.reduce((sum, group) => sum + group.count, 0) === expectedRunning, 'running sessions stay grouped by workspace')
  check(runningGroups.every((group) => group.expanded === 'true' && !group.hidden), 'running filter groups are expanded')
  await page.click('.filter-chip[data-filter="all"]')
  await sleep(250)
  check((await snapshot()).length === expected.length, 'switching back to all restores every workspace')

  console.log('JS exceptions:', JSON.stringify(page.errors))
  console.log('console errors:', JSON.stringify(page.consoleErrors))
  if (page.errors.length || page.consoleErrors.length) throw new Error('browser errors during workspace flow')
} catch (error) {
  failure = error
  console.error('WORKSPACE FLOW FAILED:', error.stack || error)
  try { console.error('page text:', (await page.text('#app')).slice(0, 1600)) } catch {}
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
