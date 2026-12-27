import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Bridge } from '../../plugin/src/bridge.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-pocket-subagents-test-'))
const stateDir = path.join(tmp, 'state')
fs.mkdirSync(stateDir, { recursive: true })
const now = Date.now()
const parentId = 'parent-1'
const subagentSummaries = [
  { sessionId: 'child-1', parentSessionId: parentId, origin: 'subagent', updatedAt: now - 1000, running: true, blank: false, agentAvailable: true, cwd: 'C:\\work\\demo', projections: { values: { title: '未命名对话' } } },
  { sessionId: 'grand-1', parentSessionId: 'child-1', origin: 'subagent', updatedAt: now - 1500, running: true, blank: false, agentAvailable: true, cwd: 'C:\\work\\demo', projections: { values: { title: '未命名对话' } } },
  { sessionId: 'done-child', parentSessionId: parentId, origin: 'subagent', updatedAt: now - 60000, running: false, blank: false, agentAvailable: true, cwd: 'C:\\work\\demo', projections: { values: { title: '已完成的子任务' } } },
]
const parentSummary = { sessionId: parentId, updatedAt: now, running: false, blank: false, agentAvailable: true, cwd: 'C:\\work\\demo', projections: { values: { title: '主会话' } } }
const event = (type, seq, time, data) => ({ type, seq, time, data })
const eventsCalls = []
let childEventsFailure = false
const fakeController = {
  async list() { return { items: [parentSummary, ...subagentSummaries] } },
  async state(request) {
    if (request.sessionId === parentId) return { running: false, active: true, pendingInput: [], queue: [], cursor: 100 }
    throw new Error('unexpected state read for ' + request.sessionId)
  },
  async events(request) {
    if (request.address.kind === 'session' && request.address.sessionId === parentId) {
      return { records: [
        event('turn/start', 1, now - 5000, { turn: 1 }),
        event('step/start', 2, now - 4990, { turn: 1, step: 1 }),
        event('assistant/message', 3, now - 4000, { turn: 1, step: 1, message: { id: 'a1', content: [{ type: 'text', text: '主会话先结束了。' }] } }),
        event('turn/end', 4, now - 3000, { turn: 1, reason: { kind: 'completed' } }),
      ], hasMore: false, cursor: 100 }
    }
    if (request.address.kind === 'subagent') {
      eventsCalls.push(request)
      if (childEventsFailure) throw Object.assign(new Error('subagent history unavailable'), { code: 'session/unavailable' })
      const id = request.address.childSessionId
      if (id === 'child-1') {
        return { records: [
          event('turn/start', 1, now - 9000, { turn: 1 }),
          event('step/start', 2, now - 8990, { turn: 1, step: 411 }),
          event('tool/call', 3, now - 2000, { turn: 1, step: 411, callId: 'call-child', name: 'pwsh', arguments: JSON.stringify({ description: '检查数据备份恢复文件', command: 'Get-ChildItem backups' }) }),
        ], hasMore: true, cursor: 3 }
      }
      if (id === 'grand-1') {
        return { records: [event('turn/start', 1, now - 7000, { turn: 1 }), event('step/start', 2, now - 6990, { turn: 1, step: 3 })], hasMore: false, cursor: 2 }
      }
      if (id === 'done-child') {
        return { records: [
          event('turn/start', 1, now - 80000, { turn: 1 }),
          event('step/start', 2, now - 79990, { turn: 1, step: 1 }),
          event('tool/call', 3, now - 79900, { turn: 1, step: 1, callId: 'call-done', name: 'read', arguments: JSON.stringify({ file_path: 'C:\\work\\demo\\report.md' }) }),
          event('tool/result', 4, now - 79800, { turn: 1, step: 1, callId: 'call-done', message: { isError: false, content: [{ type: 'text', text: 'report content' }] } }),
          event('assistant/message', 5, now - 79700, { turn: 1, step: 1, message: { id: 'a2', content: [{ type: 'text', text: '子任务已完成，结果在这里。' }] } }),
          event('turn/end', 6, now - 79000, { turn: 1, reason: { kind: 'completed' } }),
        ], hasMore: false, cursor: 6 }
      }
    }
    throw Object.assign(new Error('unexpected events request ' + JSON.stringify(request)), { code: 'bad_request' })
  },
}
const fakeSubagents = {
  calls: [],
  async listDescendants(rootId) {
    this.calls.push(rootId)
    if (rootId !== parentId) return []
    return [
      { kind: 'child', id: 'child-1', parentId, depth: 1, mode: 'continuable', label: '实现数据备份恢复 P0', name: 'agent-1', path: 'agent-1', activity: 'running', hasChildren: true },
      { kind: 'child', id: 'grand-1', parentId: 'child-1', depth: 2, mode: 'continuable', label: '审查子任务', name: 'agent-2', path: 'agent-1/agent-2', activity: 'running', hasChildren: false },
      { kind: 'child', id: 'done-child', parentId, depth: 1, mode: 'continuable', label: '已完成子任务', name: 'agent-3', activity: 'inactive', hasChildren: false },
      { kind: 'child', id: 'external-1', parentId, depth: 1, mode: 'external', label: '外部子智能体' },
      { kind: 'diagnostic', id: 'broken-1', parentId, depth: 1, reason: 'unavailable' },
    ]
  },
}
let bridge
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
  bridge = new Bridge({
    controller: fakeController,
    subagents: fakeSubagents,
    workspaceRegistry: { archivedSessionIds: [] },
    config: { port: 48931, adminPort: 48932, stateDir, serverName: 'Subagent Test PC', host: '127.0.0.1' },
    rootDir: path.join(root, 'plugin'),
    version: '1.2.12-test',
    dshVersion: '0.4.0-rc.1-test',
  })
  await bridge.start()
  const base = 'http://127.0.0.1:48931'
  const adminBase = 'http://127.0.0.1:48932'
  const adminHeaders = { 'Content-Type': 'application/json', 'X-DSHP-Admin': '1' }
  const pairCode = await (await fetch(adminBase + '/api/admin/pair-code', { method: 'POST', headers: adminHeaders, body: '{}' })).json()
  const paired = await (await fetch(base + '/api/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: pairCode.code, deviceName: 'Subagent Test Phone' }) })).json()
  const auth = { Authorization: `Bearer ${paired.token}` }

  await test('session list rolls running subagent counts up to the visible parent without listing subagents', async () => {
    const body = await (await fetch(base + '/api/sessions', { headers: auth })).json()
    assert.equal(body.sessions.length, 1)
    const parent = body.sessions[0]
    assert.equal(parent.id, parentId)
    assert.equal(parent.running, false)
    assert.equal(parent.subagentsRunning, 2)
    assert.equal(parent.subagentsTotal, 3)
    const all = await (await fetch(base + '/api/sessions?all=1', { headers: auth })).json()
    assert.equal(all.sessions.length, 4)
    assert.equal(all.sessions.find((s) => s.id === 'child-1').subagentsRunning, 1)
  })

  await test('parent detail includes labels, running state, current tool activity and recent child progress', async () => {
    const response = await fetch(base + '/api/sessions/' + parentId, { headers: auth })
    assert.equal(response.status, 200)
    const body = await response.json()
    assert.equal(body.state.running, false)
    assert.equal(body.subagentsRunning, 2)
    assert.equal(body.subagentsTotal, 3)
    assert.equal(body.subagents.length, 3)
    assert.deepEqual(body.subagents.slice(0, 2).map((s) => s.id).sort(), ['child-1', 'grand-1'])
    const child = body.subagents.find((s) => s.id === 'child-1')
    assert.equal(child.label, '实现数据备份恢复 P0')
    assert.equal(child.name, 'agent-1')
    assert.equal(child.parentId, parentId)
    assert.equal(child.depth, 1)
    assert.equal(child.mode, 'continuable')
    assert.equal(child.running, true)
    assert.equal(child.activity.kind, 'tool')
    assert.equal(child.activity.name, 'pwsh')
    assert.equal(child.activity.title, '检查数据备份恢复文件')
    assert.equal(child.progress.running, true)
    assert.equal(child.progress.step, 411)
    assert.equal(child.progress.entries[0].title, '检查数据备份恢复文件')
    assert.equal(child.progress.current.title, '检查数据备份恢复文件')
    assert.equal(child.progress.entries[0].status, 'running')
    const grand = body.subagents.find((s) => s.id === 'grand-1')
    assert.equal(grand.parentId, 'child-1')
    assert.equal(grand.depth, 2)
    assert.equal(grand.path, 'agent-1/agent-2')
    assert.equal(grand.running, true)
    assert.equal(grand.progress.running, true)
    assert.equal(grand.activity.kind, 'thinking')
    assert.ok(!body.subagents.some((s) => s.id === 'external-1' || s.id === 'broken-1'))
    const done = body.subagents.find((s) => s.id === 'done-child')
    assert.equal(done.running, false)
    assert.equal(done.progress.running, false)
    assert.equal(done.activity, null)
    assert.match(done.preview, /子任务已完成/)
    assert.equal(done.progress.entries[0].title, '读取 report.md')
    assert.equal(done.progress.entries[0].status, 'done')
    const childCall = eventsCalls.find((call) => call.address.childSessionId === 'child-1')
    assert.deepEqual(childCall.address, { kind: 'subagent', parentSessionId: parentId, childSessionId: 'child-1', mode: 'continuable' })
    const grandCall = eventsCalls.find((call) => call.address.childSessionId === 'grand-1')
    assert.deepEqual(grandCall.address, { kind: 'subagent', parentSessionId: 'child-1', childSessionId: 'grand-1', mode: 'continuable' })
  })

  await test('a child history failure does not break the parent conversation', async () => {
    childEventsFailure = true
    try {
      const response = await fetch(base + '/api/sessions/' + parentId, { headers: auth })
      assert.equal(response.status, 200)
      const body = await response.json()
      assert.equal(body.messages.length, 1)
      assert.equal(body.subagents.length, 3)
      assert.equal(body.subagentsRunning, 2)
      assert.equal(body.subagents[0].progress, null)
    } finally {
      childEventsFailure = false
    }
  })

  await test('subagents service failures are tolerated and detail still succeeds', async () => {
    const saved = bridge.subagents
    bridge.subagents = { async listDescendants() { throw new Error('service unavailable') } }
    try {
      const response = await fetch(base + '/api/sessions/' + parentId, { headers: auth })
      assert.equal(response.status, 200)
      const body = await response.json()
      assert.deepEqual(body.subagents, [])
      assert.equal(body.subagentsTotal, 0)
      assert.equal(body.subagentsRunning, 0)
      assert.equal(body.messages.length, 1)
    } finally {
      bridge.subagents = saved
    }
  })

  await test('plugin notifies the parent session when a subagent event arrives', async () => {
    const source = fs.readFileSync(path.join(root, 'plugin', 'index.js'), 'utf8')
    assert.match(source, /function parentSessionIdOf\(value\)/)
    assert.match(source, /const parent = parentSessionIdOf\(value\) \|\| \(id \? parentBySession\.get\(String\(id\)\) : null\)/)
    assert.match(source, /if \(parentId && sessionId\) parentBySession\.set\(String\(sessionId\), parentId\)/)
  })

  await test('phone UI wires subagent fields into list badges, chat header, polling and an expandable activity card', async () => {
    const app = fs.readFileSync(path.join(root, 'plugin', 'public', 'app.js'), 'utf8')
    assert.match(app, /function subagentsCardHtml\(\)/)
    assert.match(app, /function subagentEntryHtml\(item\)/)
    assert.match(app, /子智能体正在工作/)
    assert.match(app, /子智能体最近任务/)
    assert.match(app, /正在执行：/)
    assert.match(app, /最近活动 · ' \+ entries\.length \+ ' 条工具调用/)
    assert.match(app, /subagentsRunning = Number\(session\.subagentsRunning\) \|\| 0/)
    assert.match(app, /子智能体 ' \+ subagentsRunning \+ ' 运行中/)
    assert.match(app, /subagentsRunning > 0\) sub = subagentsRunning \+ ' 个子智能体正在工作…'/)
    assert.match(app, /detail\.subagents \|\| null/)
    assert.match(app, /Array\.isArray\(currentDetail\.subagents\) && currentDetail\.subagents\.some/)
    assert.match(app, /var subagentsHtml = subagentsCardHtml\(\)/)
  })

  console.log(`\n${passed} subagent visibility checks passed`)
} finally {
  try { await bridge?.close() } catch {}
  try { fs.rmSync(tmp, { recursive: true, force: true }) } catch {}
}
