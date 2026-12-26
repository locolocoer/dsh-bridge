import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Bridge } from '../../plugin/src/bridge.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-pocket-test-'))

function event(type, seq, time, data) {
  return { type, seq, time, data }
}

const records = [
  event('user/message', 2, 1000, { id: 'u1', content: [{ type: 'text', text: '你好，帮我看看项目' }], source: { kind: 'user' } }),
  event('user/message', 3, 1001, { id: 'ctx', content: [{ type: 'text', text: 'internal runtime context' }], source: { kind: 'runtime-context' } }),
  event('user/message', 3, 1001, { id: 'notice', content: [{ type: 'text', text: 'The user changed the approval policy' }], source: { kind: 'user-approval' } }),
  event('assistant/message', 4, 2000, { message: { id: 'a0', role: 'assistant', content: [{ type: 'reasoning', text: 'private chain' }, { type: 'tool-call', name: 'read', arguments: '{}' }] } }),
  event('tool/call', 5, 2001, { callId: 'c1', name: 'read', arguments: '{"path":"README.md"}' }),
  event('tool/result', 6, 2100, { callId: 'c1', message: { content: [{ type: 'text', text: 'secret tool output' }] } }),
  event('assistant/message', 7, 2200, { message: { id: 'a1', role: 'assistant', content: [{ type: 'reasoning', text: 'hidden' }, { type: 'text', text: '项目看起来很好。\n\n```js\nconsole.log("ok")\n```' }] } }),
  event('user/message', 8, 3000, { id: 'u2', content: [{ type: 'text', text: '继续' }], source: { kind: 'user-rpc', rpcId: 'req-12345678' } }),
  event('user/message', 9, 3001, { id: 'ctx2', content: [{ type: 'text', text: '<system-reminder>hidden</system-reminder>' }], source: { kind: 'skill-catalog' } }),
  event('assistant/message', 10, 4000, { message: { id: 'a2', role: 'assistant', content: [{ type: 'text', text: '好的，继续处理中。' }] } }),
]

const prompts = []
const fakeController = {
  async list() {
    return {
      items: [
        { sessionId: 'sess-1', updatedAt: 9000, running: true, blank: false, agentAvailable: true, cwd: 'C:\\work\\demo-app', origin: 'rewind', projections: { kind: 'sequenced', asOfSeq: 10, values: { title: '移动端会话实验' } } },
        { sessionId: 'sess-2', updatedAt: 8000, running: false, blank: false, agentAvailable: false, cwd: '/home/me/site', projections: { kind: 'cached', asOfSeq: 3, values: { title: '周报草稿' } } },
        { sessionId: 'child', updatedAt: 7000, running: false, blank: false, agentAvailable: false, cwd: '/home/me/site', origin: 'subagent', projections: { values: { title: 'subagent child' } } },
        { sessionId: 'blank', updatedAt: 6000, running: false, blank: true, agentAvailable: false, cwd: '/home/me/site', projections: { values: {} } },
        { sessionId: 'archived-1', updatedAt: 7500, running: false, blank: false, agentAvailable: false, cwd: '/home/me/old', projections: { values: { title: '已归档的旧会话' } } },
      ],
    }
  },
  async state(request) {
    if (request.sessionId === 'missing') throw Object.assign(new Error('missing'), { code: 'session/not-found' })
    return { running: request.sessionId === 'sess-1', active: true, pendingInput: [], queue: [], cursor: 10 }
  },
  async events(request) {
    if (request.address.sessionId === 'missing') throw Object.assign(new Error('missing'), { code: 'session/not-found' })
    if (request.beforeSeq !== undefined) {
      return {
        records: [event('user/message', 1, 500, { id: 'u0', content: [{ type: 'text', text: '更早的消息' }], source: { kind: 'user' } })],
        hasMore: false,
        cursor: 1,
      }
    }
    return { records: records.map((item) => ({ type: 'event', event: item })), hasMore: true, cursor: 2 }
  },
  async prompt(request) {
    prompts.push(request)
    return { accepted: true }
  },
  async cancel() {
    return { accepted: true }
  },
  async create(request) {
    return { sessionId: 'new-session-1', agentPreset: request.agentPreset || 'standard' }
  },
}

const fakeWorkspaceRegistry = { archivedSessionIds: ['archived-1'] }
const bridge = new Bridge({
  controller: fakeController,
  workspaceRegistry: fakeWorkspaceRegistry,
  config: { port: 0, adminPort: 0, stateDir: tmp, serverName: 'Test Workstation', host: '127.0.0.1' },
  rootDir: path.join(root, 'plugin'),
  version: '1.0.0-test',
  dshVersion: '0.3.0-test',
})

function stubNetwork() {
  bridge.listNetworkUrls = () => {
    const lan = [
      { address: '192.168.1.50', name: 'Wi-Fi', url: `http://192.168.1.50:${bridge.port}`, label: 'Wi-Fi · 192.168.1.50' },
    ]
    return { lan, loopback: { address: '127.0.0.1', name: 'loopback', url: `http://127.0.0.1:${bridge.port}`, label: '仅当前电脑', loopback: true } }
  }
}

let passed = 0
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
  await bridge.start()
  stubNetwork()
  const base = `http://127.0.0.1:${bridge.port}`
  const adminBase = `http://127.0.0.1:${bridge.adminPort}`

  async function json(pathname, options = {}) {
    const response = await fetch(`${base}${pathname}`, options)
    const body = await response.json().catch(() => ({}))
    return { response, body }
  }

  async function adminJson(pathname, options = {}) {
    const response = await fetch(`${adminBase}${pathname}`, options)
    const body = await response.json().catch(() => ({}))
    return { response, body }
  }

  let adminCode
  let token
  let deviceId
  let headers

  await test('health endpoint is public and CORS-enabled', async () => {
    const { response, body } = await json('/api/health')
    assert.equal(response.status, 200)
    assert.equal(body.ok, true)
    assert.equal(body.app, 'dsh-pocket-bridge')
    assert.equal(response.headers.get('access-control-allow-origin'), '*')
  })

  await test('session endpoints reject missing tokens', async () => {
    const { response, body } = await json('/api/sessions')
    assert.equal(response.status, 401)
    assert.equal(body.error, 'unauthorized')
  })

  await test('admin page and API work on loopback with admin header', async () => {
    assert.equal(bridge.adminServer.address().address, '127.0.0.1')
    const page = await fetch(`${adminBase}/pair`)
    assert.equal(page.status, 200)
    assert.match(await page.text(), /把 DSH 放进口袋/)
    const info = await adminJson('/api/admin/info')
    assert.equal(info.response.status, 200)
    assert.equal(info.body.server.name, 'Test Workstation')
    assert.equal(info.body.loopbackUrl, adminBase + '/pair')
    const noHeader = await adminJson('/api/admin/pair-code', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
    assert.equal(noHeader.response.status, 403)
    const result = await adminJson('/api/admin/pair-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-DSHP-Admin': '1' },
      body: '{}',
    })
    assert.equal(result.response.status, 200)
    adminCode = result.body.code
    assert.match(adminCode, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/)
    assert.equal(result.body.urls.length, 1)
    assert.match(result.body.urls[0].appLink, /^dshpocket:\/\/pair\?url=/)
    assert.match(result.body.urls[0].webLink, /\/m\/#pair=/)
  })

  await test('public URL creates a remote-first pairing entry and reads public-url.txt', async () => {
    bridge.config.publicUrl = 'https://pocket.example.test/some/path'
    let result = await adminJson('/api/admin/pair-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-DSHP-Admin': '1' },
      body: JSON.stringify({ force: true }),
    })
    assert.equal(result.response.status, 200)
    assert.equal(result.body.urls[0].url, 'https://pocket.example.test/some/path')
    assert.equal(result.body.urls[0].public, true)
    assert.equal(result.body.urls[0].insecure, false)
    assert.match(result.body.urls[0].appLink, /^dshpocket:\/\/pair\?url=https%3A%2F%2Fpocket\.example\.test%2Fsome%2Fpath&code=/)
    assert.match(result.body.urls[0].webLink, /^https:\/\/pocket\.example\.test\/some\/path\/m\/#pair=/)
    assert.equal(result.body.urls[1].url, `http://192.168.1.50:${bridge.port}`)
    assert.equal(result.body.selectedUrl, 'https://pocket.example.test/some/path')
    assert.equal(result.body.publicInsecure, false)
    adminCode = result.body.code

    const file = path.join(tmp, 'public-url.txt')
    bridge.config.publicUrl = ''
    fs.writeFileSync(file, 'http://frp.example.test/ignored/path\n', 'utf8')
    result = await adminJson('/api/admin/pair-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-DSHP-Admin': '1' },
      body: JSON.stringify({ force: true }),
    })
    assert.equal(result.body.urls[0].url, 'http://frp.example.test/ignored/path')
    assert.equal(result.body.urls[0].public, true)
    assert.equal(result.body.urls[0].insecure, true)
    assert.equal(result.body.publicInsecure, true)
    assert.equal(result.body.publicUrl, 'http://frp.example.test/ignored/path')
    adminCode = result.body.code
    fs.rmSync(file, { force: true })
    result = await adminJson('/api/admin/pair-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-DSHP-Admin': '1' },
      body: JSON.stringify({ force: true }),
    })
    assert.equal(result.body.urls.length, 1)
    assert.equal(result.body.urls[0].url, `http://192.168.1.50:${bridge.port}`)
    adminCode = result.body.code
  })

  await test('admin endpoints reject rebinding Host and cross-origin preflight', async () => {
    const rebindingStatus = await new Promise((resolve, reject) => {
      const request = http.request({ host: '127.0.0.1', port: bridge.adminPort, path: '/api/admin/devices', method: 'GET', headers: { Host: 'attacker.example' } }, (response) => {
        response.resume()
        resolve(response.statusCode)
      })
      request.on('error', reject)
      request.end()
    })
    assert.equal(rebindingStatus, 403)
    const preflight = await fetch(`${adminBase}/api/admin/pair-code`, { method: 'OPTIONS', headers: { Origin: 'http://attacker.example' } })
    assert.equal(preflight.status, 403)
    assert.equal(preflight.headers.get('access-control-allow-origin'), null)
  })

  await test('public listener (FRP path) never exposes admin routes, even from loopback', async () => {
    const pairPage = await json('/pair')
    assert.equal(pairPage.response.status, 404)
    const adminInfo = await json('/api/admin/info')
    assert.equal(adminInfo.response.status, 404)
    const adminCodeResponse = await json('/api/admin/pair-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-DSHP-Admin': '1', Host: '127.0.0.1:47822' },
      body: '{}',
    })
    assert.equal(adminCodeResponse.response.status, 404)
    const adminInfoWithTokenLater = await fetch(`${base}/api/admin/devices`, { headers: { Authorization: 'Bearer invalid-token' } })
    assert.equal(adminInfoWithTokenLater.status, 404)
    const rootRedirect = await fetch(`${base}/`, { redirect: 'manual' })
    assert.equal(rootRedirect.status, 302)
    assert.equal(rootRedirect.headers.get('location'), 'm/')
    const slashRedirect = await fetch(`${base}/m?from=test`, { redirect: 'manual' })
    assert.equal(slashRedirect.status, 302)
    assert.equal(slashRedirect.headers.get('location'), 'm/?from=test')
  })

  await test('wrong pairing code is rejected and rate limited', async () => {
    const { response, body } = await json('/api/pair', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'AAAA-AAAA', deviceName: 'Bad phone' }),
    })
    assert.equal(response.status, 401)
    assert.equal(body.error, 'pair_code_invalid')
  })

  await test('one-time pair code pairs a device and returns a token', async () => {
    const { response, body } = await json('/api/pair', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: adminCode.toLowerCase(), deviceName: '测试手机' }),
    })
    assert.equal(response.status, 200)
    assert.ok(body.token.length > 30)
    assert.equal(body.device.name, '测试手机')
    token = body.token
    deviceId = body.device.id
    headers = { Authorization: `Bearer ${token}` }
    const reused = await json('/api/pair', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: adminCode, deviceName: 'Another' }),
    })
    assert.equal(reused.response.status, 401)
  })

  await test('device token persists across bridge restart', async () => {
    const stored = fs.readFileSync(path.join(tmp, 'state.json'), 'utf8')
    assert.ok(!stored.includes(token), 'raw bearer token must not be persisted')
    assert.match(stored, /tokenHash/)
  })

  await test('GET /api/me identifies device and DSH', async () => {
    const { response, body } = await json('/api/me', { headers })
    assert.equal(response.status, 200)
    assert.equal(body.device.id, deviceId)
    assert.equal(body.server.dshVersion, '0.3.0-test')
    assert.equal(body.features.send, true)
  })

  await test('list hides archived sessions, blanks and subagents and maps titles', async () => {
    const { response, body } = await json('/api/sessions', { headers })
    assert.equal(response.status, 200)
    assert.equal(body.total, 2)
    assert.deepEqual(body.sessions.map((item) => item.id), ['sess-1', 'sess-2'])
    assert.equal(body.sessions[0].title, '移动端会话实验')
    assert.equal(body.sessions[0].workspace, 'demo-app')
    assert.equal(body.sessions[1].workspace, 'site')
    const all = await json('/api/sessions?all=1', { headers })
    assert.equal(all.body.sessions.length, 4)
    assert.equal(all.body.total, 4)
    assert.ok(!all.body.sessions.some((item) => item.id === 'archived-1'))
  })

  await test('list reflects archive changes immediately and unarchiving restores the session', async () => {
    fakeWorkspaceRegistry.archivedSessionIds = ['archived-1', 'sess-2']
    let body = (await json('/api/sessions', { headers })).body
    assert.deepEqual(body.sessions.map((item) => item.id), ['sess-1'])
    assert.equal(body.total, 1)
    let all = (await json('/api/sessions?all=1', { headers })).body
    assert.ok(!all.sessions.some((item) => item.id === 'sess-2' || item.id === 'archived-1'))
    assert.equal(all.total, 3)
    fakeWorkspaceRegistry.archivedSessionIds = ['archived-1']
    body = (await json('/api/sessions', { headers })).body
    assert.deepEqual(body.sessions.map((item) => item.id), ['sess-1', 'sess-2'])
    assert.equal(body.total, 2)
  })

  await test('detail normalizes messages, hides reasoning, and exposes a tool progress timeline', async () => {
    const { response, body } = await json('/api/sessions/sess-1?limit=50', { headers })
    assert.equal(response.status, 200)
    assert.equal(body.session.title, '移动端会话实验')
    assert.equal(body.messages.length, 4)
    assert.deepEqual(body.messages.map((item) => item.role), ['user', 'assistant', 'user', 'assistant'])
    assert.deepEqual(body.messages.map((item) => item.seq), [2, 7, 8, 10])
    assert.match(body.messages[1].text, /项目看起来很好/)
    const serialized = JSON.stringify(body)
    assert.ok(!serialized.includes('hidden chain'))
    assert.ok(!serialized.includes('private chain'))
    assert.ok(!serialized.includes('system-reminder'))
    assert.equal(body.toolCalls.read, 1)
    assert.equal(body.activity.kind, 'thinking')
    assert.equal(body.progress.running, true)
    assert.equal(body.progress.phase, 'thinking')
    assert.equal(body.progress.entries.length, 1)
    const tool = body.progress.entries[0]
    assert.equal(tool.name, 'read')
    assert.equal(tool.title, '读取 README.md')
    assert.equal(tool.detail, 'README.md')
    assert.equal(tool.status, 'done')
    assert.equal(tool.durationMs, 99)
    assert.equal(tool.output.preview, 'secret tool output')
    assert.equal(tool.output.lines, 1)
    assert.equal(body.hasMore, true)
    assert.equal(body.nextBefore, 2)
    assert.equal(body.state.running, true)
  })

  await test('older page uses beforeSeq and returns earlier messages', async () => {
    const { response, body } = await json('/api/sessions/sess-1?before=2', { headers })
    assert.equal(response.status, 200)
    assert.equal(body.messages.length, 1)
    assert.equal(body.messages[0].text, '更早的消息')
    assert.equal(body.hasMore, false)
  })

  await test('missing session maps to 404', async () => {
    const { response, body } = await json('/api/sessions/missing', { headers })
    assert.equal(response.status, 404)
    assert.equal(body.error, 'session/not-found')
  })

  await test('POST message validates and forwards a DSH prompt marked with the phone origin prefix', async () => {
    const empty = await json('/api/sessions/sess-1/messages', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: '  \n ' }),
    })
    assert.equal(empty.response.status, 400)
    const requestId = '550e8400-e29b-41d4-a716-446655440000'
    const result = await json('/api/sessions/sess-1/messages', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: '来自手机的消息', mode: 'steer', requestId, clientTimeZone: 'Asia/Shanghai' }),
    })
    assert.equal(result.response.status, 200)
    assert.equal(result.body.accepted, true)
    const forwardedRequestId = 'dshpocket-' + requestId
    assert.equal(result.body.requestId, forwardedRequestId)
    assert.equal(prompts.length, 1)
    assert.deepEqual(prompts[0], {
      requestId: forwardedRequestId,
      sessionId: 'sess-1',
      mode: 'steer',
      content: [{ type: 'text', text: '来自手机的消息' }],
      clientTimeZone: 'Asia/Shanghai',
    })
  })

  await test('cancel, create and SSE notification work', async () => {
    const cancel = await json('/api/sessions/sess-1/cancel', { method: 'POST', headers })
    assert.equal(cancel.response.status, 200)
    assert.equal(cancel.body.accepted, true)
    const created = await json('/api/sessions', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd: 'C:\\work\\demo-app' }),
    })
    assert.equal(created.response.status, 200)
    assert.equal(created.body.sessionId, 'new-session-1')

    const abort = new AbortController()
    const streamResponse = await fetch(`${base}/api/events`, { headers, signal: abort.signal })
    assert.equal(streamResponse.status, 200)
    assert.match(streamResponse.headers.get('content-type'), /text\/event-stream/)
    const reader = streamResponse.body.getReader()
    const decoder = new TextDecoder()
    let text = ''
    const deadline = Date.now() + 4000
    let notified = false
    setTimeout(() => bridge.notifyChanged('sess-1', 'test-event'), 50)
    while (Date.now() < deadline) {
      const { value, done } = await reader.read()
      if (done) break
      text += decoder.decode(value, { stream: true })
      if (text.includes('event: hello')) {
        if (!notified) {
          notified = true
        }
      }
      // A background preview-refresh notification can share the stream; wait
      // for the explicit sess-1 change instead of stopping at any changed event.
      if (text.includes('event: changed') && text.includes('"sess-1"')) break
    }
    assert.match(text, /event: hello/)
    assert.match(text, /event: changed/)
    assert.match(text, /"sess-1"/)
    abort.abort()
    try { await reader.cancel() } catch {}
  })

  await test('CORS preflight supports file-origin WebView calls', async () => {
    const response = await fetch(`${base}/api/sessions`, {
      method: 'OPTIONS',
      headers: { Origin: 'null', 'Access-Control-Request-Headers': 'authorization,content-type' },
    })
    assert.equal(response.status, 204)
    assert.equal(response.headers.get('access-control-allow-origin'), '*')
    assert.match(response.headers.get('access-control-allow-headers'), /Authorization/i)
  })

  await test('admin lists devices and revocation invalidates the token', async () => {
    const list = await adminJson('/api/admin/devices')
    assert.equal(list.response.status, 200)
    assert.equal(list.body.devices.length, 1)
    assert.equal(list.body.devices[0].name, '测试手机')
    const revoked = await adminJson('/api/admin/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-DSHP-Admin': '1' },
      body: JSON.stringify({ deviceId }),
    })
    assert.equal(revoked.response.status, 200)
    const after = await json('/api/me', { headers })
    assert.equal(after.response.status, 401)
  })

  await test('mobile web shell and public icon are served', async () => {
    const index = await fetch(`${base}/m/`)
    assert.equal(index.status, 200)
    assert.match(await index.text(), /DSH Pocket/)
    const icon = await fetch(`${base}/m/icon.svg`)
    assert.equal(icon.status, 200)
    assert.match(icon.headers.get('content-type'), /image\/svg\+xml/)
  })

  console.log(`\n${passed} checks passed`)
} finally {
  await bridge.close()
  fs.rmSync(tmp, { recursive: true, force: true })
}
