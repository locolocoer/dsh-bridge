// End-to-end phone flow for current-session permission presets and one-shot
// approval requests (from an isolated test Bridge, no production DSH touched).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Bridge } from '../plugin/src/bridge.js'
import { launchEdge, closeEdge, sleep, CdpPage } from './cdp.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const screenshots = path.join(root, 'screenshots')
const profile = path.join(root, '.edge-profile-permission')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-pocket-permission-ui-'))
const sessionId = 'sess-permission-ui'
let currentPermission = 'workspace-write'
let running = false
const permissionCalls = []
const catalog = {
  options: [
    { value: 'read-only', name: 'read-only' },
    { value: 'workspace-write', name: 'workspace-write' },
    { value: 'danger-full-access', name: 'danger-full-access' },
  ],
  defaultPreset: 'workspace-write',
}
const permissionPresets = {
  catalog() { return catalog },
  async setPreset(request) {
    permissionCalls.push({ sessionId: request.sessionId, preset: request.preset })
    if (request.sessionId !== sessionId || !catalog.options.some((option) => option.value === request.preset)) {
      throw Object.assign(new Error('unknown permission preset or session'), { code: 'gateway/bad-request' })
    }
    currentPermission = request.preset
    return { currentValue: currentPermission }
  },
}
const fakeController = {
  async list() {
    return {
      items: [{
        sessionId,
        updatedAt: Date.now(),
        running,
        blank: false,
        agentAvailable: true,
        cwd: tmp,
        projections: { values: { title: '权限与审批测试', permissions: { currentValue: currentPermission } } },
      }],
    }
  },
  async state() { return { running, active: true, pendingInput: [], queue: [], cursor: 0 } },
  async events() { return { records: [], hasMore: false, cursor: 0 } },
  async cancel() { return { accepted: true } },
}

const port = 48871
const adminPort = 48872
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
async function waitToastGone() {
  await page.waitFor("!document.getElementById('toast').classList.contains('is-visible')", { timeout: 8000 })
}
function approvalRequest(toolName, reason, displayReason) {
  const controller = new AbortController()
  return {
    controller,
    request: {
      agent: { id: sessionId, session: { header: { origin: 'ordinary' } } },
      toolName,
      callId: 'call-' + toolName,
      reason,
      displayReason,
      signal: controller.signal,
    },
  }
}

try {
  bridge = new Bridge({
    controller: fakeController,
    permissionPresets,
    config: { port, adminPort, stateDir: path.join(tmp, 'state'), serverName: 'Permission UI PC', host: '127.0.0.1' },
    rootDir: path.join(root, 'plugin'),
    version: '1.2.0-test',
    dshVersion: '0.3.0-test',
  })
  await bridge.start()
  const pair = await (await fetch(adminBase + '/api/admin/pair-code', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DSHP-Admin': '1' }, body: '{}' })).json()

  const externalCdpPort = Number(process.env.DSH_CDP_PORT || 0)
  if (externalCdpPort) {
    const targets = await (await fetch(`http://127.0.0.1:${externalCdpPort}/json/list`)).json()
    const target = targets.find((item) => item.type === 'page')
    if (!target) throw new Error('external Edge instance has no page target')
    page = await new CdpPage(target.webSocketDebuggerUrl, { port: externalCdpPort }).connect()
  } else {
    page = await launchEdge({ port: 9373, profile })
  }
  await page.setupMobile()
  await page.navigate(`${base}/m/#pair=${encodeURIComponent(pair.code)}`, 300)
  await page.waitFor("!document.querySelector('#listView').hidden", { timeout: 20000 })
  await page.waitFor("document.querySelector('.session-card') !== null", { timeout: 15000 })
  await page.waitFor("!document.querySelector('#toast').classList.contains('is-visible')", { timeout: 6000 })
  await page.evaluate("document.querySelector('.session-card').click()")
  await page.waitFor("!document.querySelector('#chatView').hidden", { timeout: 10000 })
  await page.waitFor("document.getElementById('permissionChip') !== null && !document.getElementById('permissionChip').hidden", { timeout: 12000 })

  const chip = await page.evaluate("(() => { const el = document.getElementById('permissionChip'); const r = el.getBoundingClientRect(); return { text: el.innerText, w: Math.round(r.width), h: Math.round(r.height), label: el.getAttribute('aria-label') } })()")
  check(chip.text.includes('工作区内修改') && chip.w >= 44 && chip.h >= 44 && chip.label.includes('当前会话权限'), 'permission chip shows the current mode and meets 44×44 with a label')

  await page.click('#permissionChip')
  await page.waitFor("document.querySelectorAll('#permissionOptions .permission-option').length === 3", { timeout: 10000 })
  const sheetState = await page.evaluate("(() => { const opts = [...document.querySelectorAll('#permissionOptions .permission-option')]; return { checked: opts.find((el) => el.getAttribute('aria-checked') === 'true')?.dataset.permissionPreset || '', labels: opts.map((el) => el.querySelector('strong').textContent), minHeight: Math.min(...opts.map((el) => Math.round(el.getBoundingClientRect().height))), closeLabel: document.getElementById('permissionSheetCloseBtn').getAttribute('aria-label') } })()")
  console.log('permission options:', JSON.stringify(sheetState.labels))
  check(sheetState.labels.join('|') === '仅可查看|工作区内修改|完全权限' && sheetState.checked === 'workspace-write', 'sheet lists the three DSH permission presets and marks the current one')
  check(sheetState.minHeight >= 44 && sheetState.closeLabel, 'permission rows are tall enough and the close button is labelled')
  await sleep(180)
  await page.screenshot(path.join(screenshots, '19-permission-sheet.png'))
  console.log('screenshot 19-permission-sheet.png')

  await page.click('[data-permission-preset="read-only"]')
  await page.waitFor("document.getElementById('permissionSheet').hidden", { timeout: 10000 })
  await page.waitFor("document.getElementById('permissionChipText').textContent === '仅可查看'", { timeout: 10000 })
  check(permissionCalls.at(-1)?.preset === 'read-only' && currentPermission === 'read-only', 'read-only preset is sent to the DSH permission service and reflected in the chip')
  await waitToastGone()

  await page.click('#permissionChip')
  await page.waitFor("document.querySelector('[data-permission-preset=\"danger-full-access\"]') !== null", { timeout: 10000 })
  await page.click('[data-permission-preset="danger-full-access"]')
  await page.waitFor("!document.getElementById('permissionConfirm').hidden", { timeout: 5000 })
  const confirmState = await page.evaluate("(() => { const confirm = document.getElementById('permissionConfirm'); const enable = document.getElementById('permissionConfirmEnable'); return { text: confirm.innerText, disabled: enable.disabled, ack: document.getElementById('permissionAck').checked } })()")
  check(confirmState.text.includes('减少确认步骤') && confirmState.text.includes('我已了解风险') && confirmState.disabled && !confirmState.ack, 'full access requires explicit risk acknowledgement before enabling')
  await sleep(180)
  await page.screenshot(path.join(screenshots, '20-permission-confirm.png'))
  console.log('screenshot 20-permission-confirm.png')
  await page.click('#permissionAck')
  await page.waitFor("!document.getElementById('permissionConfirmEnable').disabled", { timeout: 5000 })
  await page.click('#permissionConfirmEnable')
  await page.waitFor("document.getElementById('permissionSheet').hidden", { timeout: 10000 })
  await page.waitFor("document.getElementById('permissionChipText').textContent === '完全权限'", { timeout: 10000 })
  check(permissionCalls.at(-1)?.preset === 'danger-full-access' && currentPermission === 'danger-full-access', 'acknowledged full-access switch reaches DSH and updates the chip')

  await page.click('#permissionChip')
  await page.waitFor("document.querySelector('[data-permission-preset=\"workspace-write\"]') !== null", { timeout: 10000 })
  await page.click('[data-permission-preset="workspace-write"]')
  await page.waitFor("document.getElementById('permissionSheet').hidden", { timeout: 10000 })
  await page.waitFor("document.getElementById('permissionChipText').textContent === '工作区内修改'", { timeout: 10000 })
  await waitToastGone()

  // Phone allow: the request is created on the host side and surfaces via SSE.
  bridge.turnOrigins.set(sessionId, 'phone')
  const allowed = approvalRequest('pwsh', '需要在工作区外创建文件', { zh: '请求写入工作区外的文件', en: 'Write a file outside the workspace' })
  const allowedPromise = bridge.handleApprovalRequest(allowed.request, () => new Promise(() => {}))
  await page.waitFor("!document.getElementById('approvalPanel').hidden", { timeout: 12000 })
  const approvalUi = await page.evaluate("(() => { const allow = document.getElementById('approvalAllowBtn'); const reject = document.getElementById('approvalRejectBtn'); const r = allow.getBoundingClientRect(); const rr = reject.getBoundingClientRect(); return { text: document.getElementById('approvalPanel').innerText, allowW: Math.round(r.width), allowH: Math.round(r.height), rejectW: Math.round(rr.width), rejectH: Math.round(rr.height), allowLabel: allow.getAttribute('aria-label'), rejectLabel: reject.getAttribute('aria-label') } })()")
  check(approvalUi.text.includes('需要你的审批') && approvalUi.text.includes('pwsh') && approvalUi.text.includes('请求写入工作区外的文件') && approvalUi.text.includes('只会在手机显示'), 'phone shows the tool name, localized reason and origin-routing note as soon as the request arrives')
  check(approvalUi.allowW >= 44 && approvalUi.allowH >= 44 && approvalUi.rejectW >= 44 && approvalUi.rejectH >= 44 && approvalUi.allowLabel && approvalUi.rejectLabel, 'approval buttons meet 44×44 and carry accessible names')
  await sleep(200)
  await page.screenshot(path.join(screenshots, '21-approval-request.png'))
  console.log('screenshot 21-approval-request.png')
  await page.click('#approvalAllowBtn')
  const allowedOutcome = await Promise.race([allowedPromise, sleep(5000).then(() => 'timeout')])
  check(allowedOutcome === 'allowed-once', 'phone allow resolves the waiting host approval as allowed-once')
  await page.waitFor("document.getElementById('approvalPanel').hidden", { timeout: 8000 })

  // Phone reject.
  const rejected = approvalRequest('pwsh', '需要运行一条敏感命令', { zh: '请求运行敏感命令', en: 'Run a sensitive command' })
  const rejectedPromise = bridge.handleApprovalRequest(rejected.request, () => new Promise(() => {}))
  await page.waitFor("!document.getElementById('approvalPanel').hidden", { timeout: 12000 })
  await page.click('#approvalRejectBtn')
  const rejectedOutcome = await Promise.race([rejectedPromise, sleep(5000).then(() => 'timeout')])
  check(rejectedOutcome === 'rejected', 'phone reject resolves the waiting host approval as rejected')
  await page.waitFor("document.getElementById('approvalPanel').hidden", { timeout: 8000 })

  // A locally submitted turn: the approval must stay in the desktop DSH UI
  // and never appear on the phone, even when the phone event stream is live.
  bridge.turnOrigins.set(sessionId, 'local')
  const desktop = approvalRequest('pwsh', '桌面端先回答的请求', { zh: '桌面端先回答', en: 'Desktop answers first' })
  const desktopPromise = bridge.handleApprovalRequest(desktop.request, async () => { await sleep(250); return 'rejected' })
  await sleep(120)
  const localPanelHidden = await page.evaluate("document.getElementById('approvalPanel').hidden")
  const desktopOutcome = await Promise.race([desktopPromise, sleep(5000).then(() => 'timeout')])
  check(localPanelHidden && desktopOutcome === 'rejected', 'a local turn approval goes straight to the desktop answerer and never appears on the phone')
  await page.waitFor("document.getElementById('approvalPanel').hidden", { timeout: 8000 })

  // Composer controls: permission chip, queue-send toggle and hint share one line.
  running = true
  await page.click('#chatRefreshBtn')
  await page.waitFor("!document.getElementById('composerModeRow').hidden", { timeout: 10000 })
  await page.waitFor("document.getElementById('queueHint').textContent === '回复运行中'", { timeout: 10000 })
  const controls = await page.evaluate("(() => { const r = (el) => { const x = el.getBoundingClientRect(); return { l: Math.round(x.left), r: Math.round(x.right), t: Math.round(x.top), b: Math.round(x.bottom), cy: Math.round(x.top + x.height / 2) } }; return { chip: r(document.getElementById('permissionChip')), row: r(document.getElementById('composerModeRow')), toggle: r(document.getElementById('modeToggle')), hint: r(document.getElementById('queueHint')), inner: r(document.querySelector('.composer-inner')), hintText: document.getElementById('queueHint').textContent } })()")
  const sameControlsRow = Math.abs(controls.chip.cy - controls.toggle.cy) <= 2 && Math.abs(controls.toggle.cy - controls.hint.cy) <= 2
  const controlsOrdered = controls.chip.r <= controls.toggle.l + 1 && controls.toggle.r <= controls.hint.l + 1
  const controlsInside = controls.chip.l >= controls.inner.l - 1 && controls.hint.r <= controls.inner.r + 1
  check(sameControlsRow && controlsOrdered && controlsInside, 'permission chip, queue-send toggle and hint sit on one line without wrapping or overflow')
  check(controls.hintText === '回复运行中' && controls.hint.r - controls.hint.l >= 40, 'queue hint text is concise and still visible')
  await waitToastGone()
  await sleep(350)
  await page.screenshot(path.join(screenshots, '22-composer-controls.png'))
  console.log('screenshot 22-composer-controls.png')

  // Pending request while on the session list: a banner points to the session.
  await page.click('#chatBackBtn')
  await page.waitFor("!document.querySelector('#listView').hidden", { timeout: 10000 })
  bridge.turnOrigins.set(sessionId, 'phone')
  const other = approvalRequest('pwsh', '离开会话后到达的请求', { zh: '请求在列表页可见', en: 'Visible from list' })
  const otherPromise = bridge.handleApprovalRequest(other.request, () => new Promise(() => {}))
  await page.waitFor("!document.getElementById('approvalListBanner').hidden", { timeout: 12000 })
  check(await page.evaluate("document.getElementById('approvalListBannerText').textContent.includes('1 个权限审批')"), 'session list shows a pointer when an approval is waiting')
  await page.click('#approvalListBanner')
  await page.waitFor("!document.querySelector('#chatView').hidden", { timeout: 10000 })
  await page.waitFor("!document.getElementById('approvalPanel').hidden", { timeout: 8000 })
  await page.click('#approvalRejectBtn')
  const otherOutcome = await Promise.race([otherPromise, sleep(5000).then(() => 'timeout')])
  check(otherOutcome === 'rejected', 'opening the conversation from the list allows answering the waiting approval')

  console.log('JS exceptions:', JSON.stringify(page.errors))
  console.log('console errors:', JSON.stringify(page.consoleErrors))
  if (page.errors.length || page.consoleErrors.length) throw new Error('browser errors during permission flow')
  console.log('\nPERMISSION FLOW PASSED')
} catch (error) {
  failure = error
  console.error('PERMISSION FLOW FAILED:', error.stack || error)
  try { console.error('page text:', (await page.text('#app')).slice(0, 2000)) } catch {}
  try { console.error('JS exceptions:', JSON.stringify(page?.errors)) } catch {}
  try { console.error('console errors:', JSON.stringify(page?.consoleErrors)) } catch {}
} finally {
  try { if (page) await closeEdge(page) } catch {}
  try { fs.rmSync(profile, { recursive: true, force: true }) } catch {}
  try { await bridge?.close() } catch {}
  try { fs.rmSync(tmp, { recursive: true, force: true }) } catch {}
}
if (failure) process.exit(1)
