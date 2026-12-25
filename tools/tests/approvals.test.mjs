import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Bridge } from '../../plugin/src/bridge.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-pocket-approvals-test-'))
const stateDir = path.join(tmp, 'state')
fs.mkdirSync(stateDir, { recursive: true })
const sessionId = 'sess-perm'
let currentPermission = 'workspace-write'
const permissionCalls = []
const catalog = {
  options: [
    { value: 'read-only', name: 'read-only' },
    { value: 'workspace-write', name: 'workspace-write' },
    { value: 'danger-full-access', name: 'danger-full-access' },
  ],
  defaultOptions: [{ value: 'workspace-write', name: 'workspace-write' }],
  defaultPreset: 'workspace-write',
}
const permissionPresets = {
  catalog() { return catalog },
  async setPreset(request) {
    permissionCalls.push({ sessionId: request.sessionId, preset: request.preset })
    if (request.sessionId !== sessionId) throw Object.assign(new Error('session is not live'), { code: 'gateway/bad-request' })
    if (!catalog.options.some((option) => option.value === request.preset)) throw Object.assign(new Error('unknown permission preset'), { code: 'gateway/bad-request' })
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
        running: false,
        blank: false,
        agentAvailable: true,
        cwd: tmp,
        projections: { values: { title: '权限测试', permissions: { currentValue: currentPermission } } },
      }],
    }
  },
  async state() { return { running: false, active: true, pendingInput: [], queue: [], cursor: 0 } },
  async events() { return { records: [], hasMore: false, cursor: 0 } },
  async cancel() { return { accepted: true } },
}

let bridge
let passed = 0
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function waitFor(predicate, timeout = 2000) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    if (predicate()) return
    await sleep(10)
  }
  throw new Error('waitFor timed out')
}
async function test(name, fn) {
  try {
    await fn()
    passed += 1
    console.log(`PASS ${name}`)
  } catch (error) {
    console.error(`FAIL ${name}`)
    throw error
  }
}

try {
  bridge = new Bridge({
    controller: fakeController,
    permissionPresets,
    approvalPhoneGraceMs: 1500,
    config: { port: 48861, adminPort: 48862, stateDir, serverName: 'Permission Test PC', host: '127.0.0.1' },
    rootDir: path.join(root, 'plugin'),
    version: '1.2.0-test',
    dshVersion: '0.3.0-test',
  })
  await bridge.start()
  const base = 'http://127.0.0.1:48861'
  const adminBase = 'http://127.0.0.1:48862'
  const adminHeaders = { 'Content-Type': 'application/json', 'X-DSHP-Admin': '1' }
  const pairCode = await (await fetch(adminBase + '/api/admin/pair-code', { method: 'POST', headers: adminHeaders, body: '{}' })).json()
  const paired = await (await fetch(base + '/api/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: pairCode.code, deviceName: 'Permission Test Phone' }) })).json()
  const auth = { Authorization: `Bearer ${paired.token}` }
  const jsonHeaders = { ...auth, 'Content-Type': 'application/json' }
  const permission = (preset, acknowledge) => fetch(base + `/api/sessions/${sessionId}/permission`, { method: 'POST', headers: jsonHeaders, body: JSON.stringify({ preset, acknowledge }) })
  const decision = (id, action, headers = jsonHeaders) => fetch(base + `/api/approvals/${encodeURIComponent(id)}/decision`, { method: 'POST', headers, body: JSON.stringify({ decision: action }) })
  function approvalRequest() {
    const controller = new AbortController()
    return {
      controller,
      request: {
        agent: { id: sessionId, session: { header: { origin: 'ordinary' } } },
        toolName: 'pwsh',
        callId: 'call-1',
        reason: '需要在工作区外创建文件',
        displayReason: { zh: '请求写入工作区外的文件', en: 'Write a file outside the workspace' },
        signal: controller.signal,
      },
    }
  }
  const never = () => new Promise(() => {})

  await test('permission catalog and current session selection are exposed', async () => {
    const me = await (await fetch(base + '/api/me', { headers: auth })).json()
    assert.equal(me.features.permissions, true)
    assert.equal(me.features.approvals, true)
    const sessions = await (await fetch(base + '/api/sessions', { headers: auth })).json()
    assert.equal(sessions.sessions[0].permission, 'workspace-write')
    const read = await (await fetch(base + `/api/permissions?sessionId=${sessionId}`, { headers: auth })).json()
    assert.deepEqual(read.catalog.options.map((item) => item.value), ['read-only', 'workspace-write', 'danger-full-access'])
    assert.equal(read.currentValue, 'workspace-write')
    const detail = await (await fetch(base + `/api/sessions/${sessionId}`, { headers: auth })).json()
    assert.equal(detail.session.permission, 'workspace-write')
  })
  await test('switching presets uses the official DSH permission-presets service', async () => {
    const toReadOnly = await permission('read-only')
    assert.equal(toReadOnly.status, 200)
    assert.equal((await toReadOnly.json()).currentValue, 'read-only')
    assert.deepEqual(permissionCalls.at(-1), { sessionId, preset: 'read-only' })
    const sessions = await (await fetch(base + '/api/sessions', { headers: auth })).json()
    assert.equal(sessions.sessions[0].permission, 'read-only')
    const blocked = await permission('danger-full-access')
    assert.equal(blocked.status, 400)
    assert.equal((await blocked.json()).error, 'full_access_confirmation_required')
    const before = permissionCalls.length
    assert.equal(permissionCalls.length, before)
    const full = await permission('danger-full-access', true)
    assert.equal(full.status, 200)
    assert.equal((await full.json()).currentValue, 'danger-full-access')
    assert.equal((await permission('not-a-real-preset')).status, 400)
    assert.equal((await permission('workspace-write')).status, 200)
    assert.equal(currentPermission, 'workspace-write')
  })
  await test('a pending approval is listed safely and can be allowed from the phone', async () => {
    const { request } = approvalRequest()
    const handled = bridge.handleApprovalRequest(request, never)
    await waitFor(() => bridge.publicApprovals().length === 1)
    const list = await (await fetch(base + '/api/approvals', { headers: auth })).json()
    assert.equal(list.approvals.length, 1)
    const approval = list.approvals[0]
    assert.equal(approval.sessionId, sessionId)
    assert.equal(approval.toolName, 'pwsh')
    assert.equal(approval.callId, 'call-1')
    assert.equal(approval.reason, '需要在工作区外创建文件')
    assert.equal(approval.displayReason.zh, '请求写入工作区外的文件')
    assert.equal('agent' in approval, false)
    assert.equal('signal' in approval, false)
    assert.equal((await fetch(base + '/api/approvals')).status, 401)
    assert.equal((await decision(approval.id, 'allow', { 'Content-Type': 'application/json' })).status, 401)
    const allowed = await decision(approval.id, 'allow')
    assert.equal(allowed.status, 200)
    assert.equal((await allowed.json()).approval.outcome, 'allowed-once')
    assert.equal(await handled, 'allowed-once')
    assert.equal(bridge.publicApprovals().length, 0)
    assert.equal((await decision(approval.id, 'allow')).status, 404)
  })
  await test('a phone rejection resolves the waiting host request', async () => {
    const { request } = approvalRequest()
    const handled = bridge.handleApprovalRequest(request, never)
    await waitFor(() => bridge.publicApprovals().length === 1)
    const id = bridge.publicApprovals()[0].id
    assert.equal((await decision(id, 'reject')).status, 200)
    assert.equal(await handled, 'rejected')
    assert.equal(bridge.publicApprovals().length, 0)
  })
  await test('a phone answer during the grace period never starts a desktop prompt', async () => {
    const { request } = approvalRequest()
    let nextCalls = 0
    const handled = bridge.handleApprovalRequest(request, async () => { nextCalls += 1; return 'rejected' })
    await waitFor(() => bridge.publicApprovals().length === 1)
    const id = bridge.publicApprovals()[0].id
    assert.equal((await decision(id, 'allow')).status, 200)
    assert.equal(await handled, 'allowed-once')
    await sleep(40)
    assert.equal(nextCalls, 0)
    assert.equal(bridge.publicApprovals().length, 0)
  })
  await test('after the phone grace period the card is withdrawn and the desktop owns the request', async () => {
    const { request } = approvalRequest()
    let nextCalls = 0
    let releaseDesktop
    const handled = bridge.handleApprovalRequest(request, () => {
      nextCalls += 1
      return new Promise((resolve) => { releaseDesktop = resolve })
    })
    await waitFor(() => bridge.publicApprovals().length === 1)
    const id = bridge.publicApprovals()[0].id
    await waitFor(() => nextCalls === 1, 3000)
    assert.equal(bridge.publicApprovals().length, 0)
    assert.equal((await decision(id, 'allow')).status, 404)
    releaseDesktop('rejected')
    assert.equal(await handled, 'rejected')
    assert.equal(bridge.publicApprovals().length, 0)
  })
  await test('an unavailable desktop answerer leaves the request open for the phone', async () => {
    const { request } = approvalRequest()
    const handled = bridge.handleApprovalRequest(request, async () => 'unavailable')
    await waitFor(() => bridge.publicApprovals().length === 1)
    await sleep(30)
    assert.equal(bridge.publicApprovals().length, 1)
    const id = bridge.publicApprovals()[0].id
    assert.equal((await decision(id, 'allow')).status, 200)
    assert.equal(await handled, 'allowed-once')
  })
  await test('request cancellation and subagent requests do not leak pending approvals', async () => {
    const { request, controller } = approvalRequest()
    const handled = bridge.handleApprovalRequest(request, never)
    await waitFor(() => bridge.publicApprovals().length === 1)
    controller.abort()
    assert.equal(await handled, 'cancelled')
    assert.equal(bridge.publicApprovals().length, 0)

    let nextCalls = 0
    const subagent = await bridge.handleApprovalRequest({
      agent: { id: sessionId, session: { header: { origin: 'subagent' } } },
      toolName: 'pwsh',
    }, async () => { nextCalls += 1; return 'unavailable' })
    assert.equal(subagent, 'unavailable')
    assert.equal(nextCalls, 1)
    assert.equal(bridge.publicApprovals().length, 0)
  })
  console.log(`\n${passed} permission/approval checks passed`)
} finally {
  try { await bridge?.close() } catch {}
  try { fs.rmSync(tmp, { recursive: true, force: true }) } catch {}
}
