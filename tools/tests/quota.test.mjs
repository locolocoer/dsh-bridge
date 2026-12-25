import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Bridge } from '../../plugin/src/bridge.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-pocket-quota-test-'))
const stateDir = path.join(tmp, 'state')
fs.mkdirSync(stateDir, { recursive: true })

let accountState = 'credential-stored'
let balanceMode = 'ready'
let balanceCalls = 0
let profileCalls = 0
let lastClient = null
const deepseekAccount = {
  async getState() {
    return {
      status: accountState,
      links: {
        usageUrl: 'https://platform.deepseek.com/usage',
        topUpUrl: 'https://platform.deepseek.com/top_up',
      },
      attempt: null,
    }
  },
  async getBalance(client) {
    balanceCalls += 1
    lastClient = client
    if (balanceMode === 'null') return null
    if (balanceMode === 'failed') return { status: 'failed' }
    return {
      status: 'ready',
      value: [{ currency: 'CNY', balance: '12.345' }, { currency: 'USD', balance: '0.004' }],
      bonusWallets: [{ currency: 'CNY', balance: '3.50' }],
    }
  },
  async getProfile() {
    profileCalls += 1
    return { status: 'ready', value: { id: 'user-1', name: '测试账号', contact: '138****0000', avatarUrl: 'https://example.com/a.png' } }
  },
}
const fakeController = {
  async list() { return { items: [] } },
  async state() { return { running: false, active: false, pendingInput: [], queue: [], cursor: 0 } },
  async events() { return { records: [], hasMore: false, cursor: 0 } },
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
    deepseekAccount,
    config: { port: 48881, adminPort: 48882, stateDir, serverName: 'Quota Test PC', host: '127.0.0.1' },
    rootDir: path.join(root, 'plugin'),
    version: '1.2.2-test',
    dshVersion: '0.3.0-test',
  })
  await bridge.start()
  const base = 'http://127.0.0.1:48881'
  const adminBase = 'http://127.0.0.1:48882'
  const adminHeaders = { 'Content-Type': 'application/json', 'X-DSHP-Admin': '1' }
  const pairCode = await (await fetch(adminBase + '/api/admin/pair-code', { method: 'POST', headers: adminHeaders, body: '{}' })).json()
  const paired = await (await fetch(base + '/api/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: pairCode.code, deviceName: 'Quota Test Phone' }) })).json()
  const auth = { Authorization: `Bearer ${paired.token}` }
  const read = async () => {
    const response = await fetch(base + '/api/account/quota', { headers: auth })
    return { response, body: await response.json() }
  }

  await test('quota endpoint requires a paired device and advertises its feature', async () => {
    assert.equal((await fetch(base + '/api/account/quota')).status, 401)
    const me = await (await fetch(base + '/api/me', { headers: auth })).json()
    assert.equal(me.features.quota, true)
    assert.equal((await fetch(base + '/api/account/quota', { method: 'POST', headers: auth })).status, 405)
  })
  await test('signed-in account returns sanitized wallets, profile, links and client metadata', async () => {
    const { response, body } = await read()
    assert.equal(response.status, 200)
    assert.equal(body.signedIn, true)
    assert.equal(body.balanceStatus, 'ready')
    assert.deepEqual(body.purchased, [{ currency: 'CNY', balance: '12.345' }, { currency: 'USD', balance: '0.004' }])
    assert.deepEqual(body.bonus, [{ currency: 'CNY', balance: '3.50' }])
    assert.deepEqual(body.profile, { name: '测试账号', contact: '138****0000' })
    assert.equal('avatarUrl' in body.profile, false)
    assert.equal(body.links.usageUrl, 'https://platform.deepseek.com/usage')
    assert.equal(body.links.topUpUrl, 'https://platform.deepseek.com/top_up')
    assert.equal(typeof body.fetchedAt, 'number')
    assert.equal(lastClient.version, '0.3.0-test')
    assert.equal(lastClient.locale, 'zh-CN')
    assert.equal(typeof lastClient.timezoneOffsetSeconds, 'number')
    assert.ok(balanceCalls >= 1 && profileCalls >= 1)
  })
  await test('a failed balance read is reported without leaking an error or pretending zero', async () => {
    balanceMode = 'failed'
    const { body } = await read()
    assert.equal(body.signedIn, true)
    assert.equal(body.balanceStatus, 'failed')
    assert.deepEqual(body.purchased, [])
    assert.deepEqual(body.bonus, [])
    assert.equal(body.profile.name, '测试账号')
  })
  await test('signed-out or credential-expired accounts return no wallet data', async () => {
    balanceMode = 'null'
    let result = await read()
    assert.equal(result.body.signedIn, false)
    assert.equal(result.body.balanceStatus, 'signed_out')
    assert.equal(result.body.profile, null)
    assert.deepEqual(result.body.purchased, [])
    accountState = 'signed-out'
    const callsBefore = balanceCalls
    result = await read()
    assert.equal(result.body.signedIn, false)
    assert.equal(result.body.balanceStatus, 'signed_out')
    assert.equal(balanceCalls, callsBefore, 'a signed-out account does not call the platform balance endpoint')
  })
  await test('missing DSH account service returns a clear 503', async () => {
    const saved = bridge.deepseekAccount
    bridge.deepseekAccount = null
    try {
      const { response, body } = await read()
      assert.equal(response.status, 503)
      assert.equal(body.error, 'account_unavailable')
    } finally {
      bridge.deepseekAccount = saved
    }
  })
  console.log(`\n${passed} quota checks passed`)
} finally {
  try { await bridge?.close() } catch {}
  try { fs.rmSync(tmp, { recursive: true, force: true }) } catch {}
}
