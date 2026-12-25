import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Bridge } from '../../plugin/src/bridge.js'
import { summaryView } from '../../plugin/src/normalize.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-pocket-models-test-'))
const stateDir = path.join(tmp, 'state')
fs.mkdirSync(stateDir, { recursive: true })

const catalog = {
  default: { provider: 'deepseek-account', model: 'deepseek-chat', reasoningEffort: 'medium' },
  routableProviders: ['deepseek-account', 'deepseek', 'broken'],
  groups: [
    {
      id: 'deepseek-account',
      name: 'DeepSeek 账号',
      secret: 'provider-secret-must-not-leak',
      models: [
        {
          id: 'deepseek-chat',
          name: 'DeepSeek Chat',
          description: '适合日常对话与代码',
          badge: { label: '推荐', tone: 'success' },
          secret: 'model-secret-must-not-leak',
          reasoning: {
            efforts: [
              { id: 'low', name: '低', description: '更快' },
              { id: 'medium', name: '中' },
              { id: 'high', name: '高', description: '更深入' },
            ],
            defaultEffort: 'medium',
          },
        },
        {
          id: 'deepseek-reasoner',
          name: 'DeepSeek Reasoner',
          reasoning: {
            efforts: [
              { id: 'high', name: '高' },
              { id: 'max', name: '最高' },
            ],
            defaultEffort: 'high',
          },
        },
      ],
    },
    {
      id: 'deepseek',
      name: 'DeepSeek API',
      models: [{ id: 'deepseek-chat', name: 'DeepSeek Chat API' }],
    },
  ],
  failures: [{ id: 'broken', name: 'Broken Provider', message: '缺少 API Key', secret: 'failure-secret' }],
}

const selectCalls = []
const fakeController = {
  async list() {
    return {
      items: [{
        sessionId: 'sess-model-1',
        updatedAt: Date.now(),
        running: false,
        blank: false,
        agentAvailable: true,
        cwd: tmp,
        projections: {
          values: {
            title: '模型测试',
            modelSelection: {
              lastUsed: { provider: 'deepseek-account', model: 'deepseek-chat', reasoningEffort: 'medium' },
              next: { provider: 'deepseek-account', model: 'deepseek-chat', reasoningEffort: 'medium' },
            },
          },
        },
      }],
    }
  },
  async state() { return { running: false, active: true, pendingInput: [], queue: [], cursor: 0 } },
  async events() { return { records: [], hasMore: false, cursor: 0 } },
  async selectModel(request) {
    selectCalls.push(request)
    return { selected: { ...request } }
  },
}
const modelController = { async catalog() { return catalog } }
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
    modelController,
    config: { port: 48895, adminPort: 48896, stateDir, serverName: 'Models Test PC', host: '127.0.0.1' },
    rootDir: path.join(root, 'plugin'),
    version: '1.2.3-test',
    dshVersion: '0.3.0-test',
  })
  await bridge.start()
  const base = 'http://127.0.0.1:48895'
  const adminBase = 'http://127.0.0.1:48896'
  const adminHeaders = { 'Content-Type': 'application/json', 'X-DSHP-Admin': '1' }
  const pairCode = await (await fetch(adminBase + '/api/admin/pair-code', { method: 'POST', headers: adminHeaders, body: '{}' })).json()
  const paired = await (await fetch(base + '/api/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: pairCode.code, deviceName: 'Models Test Phone' }) })).json()
  const auth = { Authorization: `Bearer ${paired.token}`, 'Content-Type': 'application/json' }
  const readCatalog = async () => {
    const response = await fetch(base + '/api/models', { headers: auth })
    return { response, body: await response.json() }
  }
  const select = async (body) => {
    const response = await fetch(base + '/api/sessions/sess-model-1/model', { method: 'POST', headers: auth, body: JSON.stringify(body) })
    return { response, body: await response.json() }
  }

  await test('model endpoints require pairing and advertise the feature', async () => {
    assert.equal((await fetch(base + '/api/models')).status, 401)
    const me = await (await fetch(base + '/api/me', { headers: auth })).json()
    assert.equal(me.features.models, true)
    assert.equal((await fetch(base + '/api/models', { method: 'POST', headers: auth })).status, 405)
  })
  await test('catalog returns grouped models, reasoning efforts, defaults and failures without extra fields', async () => {
    const { response, body } = await readCatalog()
    assert.equal(response.status, 200)
    const value = body.catalog
    assert.deepEqual(value.default, { provider: 'deepseek-account', model: 'deepseek-chat', reasoningEffort: 'medium' })
    assert.deepEqual(value.groups.map((group) => group.id), ['deepseek-account', 'deepseek'])
    assert.deepEqual(value.groups[0].models[0].reasoning, {
      efforts: [
        { id: 'low', name: '低', description: '更快' },
        { id: 'medium', name: '中' },
        { id: 'high', name: '高', description: '更深入' },
      ],
      defaultEffort: 'medium',
    })
    assert.equal(value.groups[0].models[1].reasoning.defaultEffort, 'high')
    assert.deepEqual(value.failures, [{ id: 'broken', name: 'Broken Provider', message: '缺少 API Key' }])
    const serialized = JSON.stringify(value)
    assert.equal(serialized.includes('secret'), false)
    assert.equal(serialized.includes('badge'), false)
    assert.equal('secret' in value.groups[0], false)
  })
  await test('selecting a model calls DSH sessionController.selectModel for this session only', async () => {
    const before = selectCalls.length
    const { response, body } = await select({ provider: 'deepseek-account', model: 'deepseek-reasoner' })
    assert.equal(response.status, 200)
    assert.equal(body.ok, true)
    assert.equal(body.sessionId, 'sess-model-1')
    assert.deepEqual(body.selected, { provider: 'deepseek-account', model: 'deepseek-reasoner' })
    assert.equal(selectCalls.length, before + 1)
    assert.deepEqual(selectCalls.at(-1), { sessionId: 'sess-model-1', provider: 'deepseek-account', model: 'deepseek-reasoner' })
  })
  await test('selecting a reasoning effort sends the exact provider, model and effort id', async () => {
    const { response, body } = await select({ provider: 'deepseek-account', model: 'deepseek-reasoner', reasoningEffort: 'max' })
    assert.equal(response.status, 200)
    assert.deepEqual(body.selected, { provider: 'deepseek-account', model: 'deepseek-reasoner', reasoningEffort: 'max' })
    assert.deepEqual(selectCalls.at(-1), { sessionId: 'sess-model-1', provider: 'deepseek-account', model: 'deepseek-reasoner', reasoningEffort: 'max' })
  })
  await test('unknown models and unsupported reasoning efforts are rejected before DSH is called', async () => {
    const before = selectCalls.length
    let result = await select({ provider: 'nope', model: 'ghost', reasoningEffort: 'high' })
    assert.equal(result.response.status, 400)
    assert.equal(result.body.error, 'model_not_available')
    result = await select({ provider: 'deepseek-account', model: 'deepseek-chat', reasoningEffort: 'extreme' })
    assert.equal(result.response.status, 400)
    assert.equal(result.body.error, 'reasoning_effort_unavailable')
    result = await select({ provider: 'deepseek', model: 'deepseek-chat', reasoningEffort: 'high' })
    assert.equal(result.response.status, 400)
    assert.equal(result.body.error, 'reasoning_effort_unavailable')
    result = await select({ provider: '', model: 'deepseek-chat' })
    assert.equal(result.response.status, 400)
    assert.equal(result.body.error, 'bad_model_selection')
    assert.equal(selectCalls.length, before)
    assert.equal((await fetch(base + '/api/sessions/sess-model-1/model', { headers: auth })).status, 405)
  })
  await test('missing model controller returns a clear 503', async () => {
    const saved = bridge.modelController
    bridge.modelController = null
    try {
      const { response, body } = await readCatalog()
      assert.equal(response.status, 503)
      assert.equal(body.error, 'model_catalog_unavailable')
      const selected = await select({ provider: 'deepseek-account', model: 'deepseek-chat' })
      assert.equal(selected.response.status, 503)
    } finally {
      bridge.modelController = saved
    }
  })
  await test('session summaries expose sanitized modelSelection next/lastUsed values', async () => {
    const summary = summaryView({
      sessionId: 'sess-model-1',
      projections: {
        values: {
          title: '模型测试',
          modelSelection: {
            lastUsed: { provider: 'deepseek-account', model: 'deepseek-chat', reasoningEffort: 'medium', secret: 'x'.repeat(20) },
            next: { provider: 'deepseek-account', model: 'deepseek-reasoner', reasoningEffort: 'high', extra: true },
          },
        },
      },
    })
    assert.deepEqual(summary.modelSelection, {
      lastUsed: { provider: 'deepseek-account', model: 'deepseek-chat', reasoningEffort: 'medium' },
      next: { provider: 'deepseek-account', model: 'deepseek-reasoner', reasoningEffort: 'high' },
    })
    assert.equal(summaryView({ sessionId: 'x', projections: { values: { modelSelection: { next: null, lastUsed: null } } } }).modelSelection, null)
  })
  console.log(`\n${passed} model selection checks passed`)
} finally {
  try { await bridge?.close() } catch {}
  try { fs.rmSync(tmp, { recursive: true, force: true }) } catch {}
}
