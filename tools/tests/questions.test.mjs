import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Bridge } from '../../plugin/src/bridge.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-pocket-questions-test-'))
const stateDir = path.join(tmp, 'state')
fs.mkdirSync(stateDir, { recursive: true })
const sessionId = 'sess-question'
const fakeController = {
  async list() { return { items: [] } },
  async state() { return { running: false, active: true, pendingInput: [], queue: [], cursor: 0 } },
  async events() { return { records: [], hasMore: false, cursor: 0 } },
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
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
async function waitFor(predicate, timeout = 2500) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    if (predicate()) return
    await sleep(10)
  }
  throw new Error('waitFor timed out')
}
function questionRequest(questions = null) {
  const controller = new AbortController()
  return {
    controller,
    request: {
      agent: { id: sessionId, session: { header: { origin: 'ordinary' } } },
      questions: questions || [
        { id: 'q1', header: '范围', question: '要使用哪个权限模式？', options: [{ label: '工作区内修改', description: '只改工作区' }, { label: '完全权限' }] },
        { id: 'q2', question: '需要哪些附加选项？', multiSelect: true, options: [{ label: '日志' }, { label: '截图' }, { label: '不需要' }] },
      ],
      signal: controller.signal,
    },
  }
}

try {
  bridge = new Bridge({
    controller: fakeController,
    config: { port: 48911, adminPort: 48912, stateDir, serverName: 'Questions Test PC', host: '127.0.0.1' },
    rootDir: path.join(root, 'plugin'),
    version: '1.2.6-test',
    dshVersion: '0.3.0-test',
  })
  await bridge.start()
  const base = 'http://127.0.0.1:48911'
  const adminBase = 'http://127.0.0.1:48912'
  const adminHeaders = { 'Content-Type': 'application/json', 'X-DSHP-Admin': '1' }
  const pairCode = await (await fetch(adminBase + '/api/admin/pair-code', { method: 'POST', headers: adminHeaders, body: '{}' })).json()
  const paired = await (await fetch(base + '/api/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: pairCode.code, deviceName: 'Questions Test Phone' }) })).json()
  const auth = { Authorization: `Bearer ${paired.token}` }
  const jsonHeaders = { ...auth, 'Content-Type': 'application/json' }
  const answerQuestion = (id, answers) => fetch(base + `/api/questions/${encodeURIComponent(id)}/answer`, { method: 'POST', headers: jsonHeaders, body: JSON.stringify({ answers }) })
  const readQuestions = async () => (await (await fetch(base + '/api/questions', { headers: auth })).json()).questions

  await test('question endpoints require pairing and advertise the feature', async () => {
    assert.equal((await fetch(base + '/api/questions')).status, 401)
    const me = await (await fetch(base + '/api/me', { headers: auth })).json()
    assert.equal(me.features.questions, true)
    assert.equal((await fetch(base + '/api/questions', { method: 'POST', headers: auth })).status, 405)
  })
  await test('a phone-submitted turn answers a single and multi-select batch without prompting desktop', async () => {
    bridge.turnOrigins.set(sessionId, 'phone')
    let nextCalls = 0
    const { request } = questionRequest()
    const handled = bridge.handleUserQuestionsRequest(request, async () => { nextCalls += 1; return { answers: [] } })
    await waitFor(() => bridge.publicQuestions().length === 1)
    const pending = await readQuestions()
    assert.equal(pending.length, 1)
    assert.equal(pending[0].sessionId, sessionId)
    assert.equal(pending[0].questions.length, 2)
    assert.equal('agent' in pending[0], false)
    assert.equal('signal' in pending[0], false)
    const response = await answerQuestion(pending[0].id, [
      { id: 'q1', selected: ['完全权限'] },
      { id: 'q2', selected: ['日志', '截图'] },
    ])
    assert.equal(response.status, 200)
    assert.deepEqual(await handled, { answers: [
      { id: 'q1', selected: ['完全权限'] },
      { id: 'q2', selected: ['日志', '截图'] },
    ] })
    assert.equal(nextCalls, 0)
    assert.equal(bridge.publicQuestions().length, 0)
    assert.equal((await answerQuestion(pending[0].id, [{ id: 'q1', selected: [] }, { id: 'q2', selected: [] }])).status, 404)
  })
  await test('single-select custom overrides the choice while multi-select custom supplements it', async () => {
    bridge.turnOrigins.set(sessionId, 'phone')
    const { request } = questionRequest()
    const handled = bridge.handleUserQuestionsRequest(request, async () => ({ answers: [] }))
    await waitFor(() => bridge.publicQuestions().length === 1)
    const id = bridge.publicQuestions()[0].id
    const invalid = await answerQuestion(id, [{ id: 'q1', selected: ['不存在'] }, { id: 'q2', selected: [] }])
    assert.equal(invalid.status, 400)
    assert.equal((await invalid.json()).error, 'bad_question_answer')
    assert.equal(bridge.publicQuestions().length, 1)
    const response = await answerQuestion(id, [
      { id: 'q1', selected: ['完全权限'], custom: '  我来决定  ' },
      { id: 'q2', selected: ['日志'], custom: '只要错误日志' },
    ])
    assert.equal(response.status, 200)
    assert.deepEqual(await handled, { answers: [
      { id: 'q1', selected: [], custom: '我来决定' },
      { id: 'q2', selected: ['日志'], custom: '只要错误日志' },
    ] })
  })
  await test('missing answers or extra single-select choices are rejected without closing the question', async () => {
    bridge.turnOrigins.set(sessionId, 'phone')
    const { request } = questionRequest()
    const handled = bridge.handleUserQuestionsRequest(request, async () => ({ answers: [] }))
    await waitFor(() => bridge.publicQuestions().length === 1)
    const id = bridge.publicQuestions()[0].id
    for (const answers of [
      [{ id: 'q1', selected: ['完全权限'] }],
      [{ id: 'q1', selected: ['工作区内修改', '完全权限'] }, { id: 'q2', selected: [] }],
      [{ id: 'q2', selected: [] }, { id: 'q1', selected: [] }, { id: 'q3', selected: [] }],
    ]) {
      const bad = await answerQuestion(id, answers)
      assert.equal(bad.status, 400)
      assert.equal((await bad.json()).error, 'bad_question_answer')
    }
    assert.equal(bridge.publicQuestions().length, 1)
    assert.equal((await answerQuestion(id, [{ id: 'q1', selected: [] }, { id: 'q2', selected: [] }])).status, 200)
    assert.deepEqual(await handled, { answers: [{ id: 'q1', selected: [] }, { id: 'q2', selected: [] }] })
  })
  await test('a phone-submitted turn keeps its question on the phone past the old grace and never calls the desktop answerer', async () => {
    bridge.turnOrigins.set(sessionId, 'phone')
    let nextCalls = 0
    const { request } = questionRequest()
    const handled = bridge.handleUserQuestionsRequest(request, async () => { nextCalls += 1; return { answers: [] } })
    await waitFor(() => bridge.publicQuestions().length === 1)
    const id = bridge.publicQuestions()[0].id
    await sleep(1700)
    assert.equal(nextCalls, 0)
    assert.equal(bridge.publicQuestions().length, 1)
    assert.equal((await answerQuestion(id, [{ id: 'q1', selected: ['工作区内修改'] }, { id: 'q2', selected: [] }])).status, 200)
    assert.deepEqual(await handled, { answers: [{ id: 'q1', selected: ['工作区内修改'] }, { id: 'q2', selected: [] }] })
    assert.equal(nextCalls, 0)
  })
  await test('a locally submitted turn goes straight to the desktop answerer and never queues a phone question', async () => {
    bridge.turnOrigins.set(sessionId, 'local')
    let nextCalls = 0
    let releaseDesktop
    const desktopAnswer = { answers: [{ id: 'q1', selected: ['工作区内修改'] }, { id: 'q2', selected: ['不需要'] }] }
    const { request } = questionRequest()
    const handled = bridge.handleUserQuestionsRequest(request, () => {
      nextCalls += 1
      return new Promise((resolve) => { releaseDesktop = resolve })
    })
    await waitFor(() => nextCalls === 1, 500)
    assert.equal(bridge.publicQuestions().length, 0)
    releaseDesktop(desktopAnswer)
    assert.deepEqual(await handled, desktopAnswer)
    assert.equal(bridge.publicQuestions().length, 0)
  })
  await test('a local turn with NO_PROVIDER from the desktop answerer stays local and does not fall back to the phone', async () => {
    bridge.turnOrigins.set(sessionId, 'local')
    let nextCalls = 0
    const { request } = questionRequest()
    const handled = bridge.handleUserQuestionsRequest(request, async () => {
      nextCalls += 1
      throw Object.assign(new Error('no user-questions answerer accepted the request'), { code: 'NO_PROVIDER' })
    })
    await assert.rejects(handled, /no user-questions answerer accepted/)
    assert.equal(nextCalls, 1)
    assert.equal(bridge.publicQuestions().length, 0)
  })
  await test('abort, subagent requests and specialized intents are delegated or rejected without leaking phone prompts', async () => {
    bridge.turnOrigins.set(sessionId, 'phone')
    const { request, controller } = questionRequest()
    const handled = bridge.handleUserQuestionsRequest(request, async () => ({ answers: [] }))
    await waitFor(() => bridge.publicQuestions().length === 1)
    controller.abort()
    await assert.rejects(handled)
    assert.equal(bridge.publicQuestions().length, 0)

    let nextCalls = 0
    const subagent = questionRequest()
    subagent.request.agent.session.header.origin = 'subagent'
    assert.deepEqual(await bridge.handleUserQuestionsRequest(subagent.request, async () => { nextCalls += 1; return { answers: [] } }), { answers: [] })
    const intent = questionRequest([{ id: 'p', question: 'Approve plan?', detail: 'Plan text', intent: { kind: 'plan-review', approve: 'Approve' }, options: [{ label: 'Approve' }] }])
    assert.deepEqual(await bridge.handleUserQuestionsRequest(intent.request, async () => { nextCalls += 1; return { answers: [{ id: 'p', selected: ['Approve'] }] } }), { answers: [{ id: 'p', selected: ['Approve'] }] })
    assert.equal(nextCalls, 2)
    assert.equal(bridge.publicQuestions().length, 0)
  })
  console.log(`\n${passed} user-question checks passed`)
} finally {
  try { await bridge?.close() } catch {}
  try { fs.rmSync(tmp, { recursive: true, force: true }) } catch {}
}
