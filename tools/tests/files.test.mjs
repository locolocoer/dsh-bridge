import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Bridge } from '../../plugin/src/bridge.js'
import { scanFileReferences } from '../../plugin/src/files.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-pocket-files-test-'))
const workspace = path.join(tmp, 'workspace')
const outside = path.join(tmp, 'outside')
const stateDir = path.join(tmp, 'state')
fs.mkdirSync(workspace, { recursive: true })
fs.mkdirSync(outside, { recursive: true })
fs.mkdirSync(stateDir, { recursive: true })

const readme = path.join(workspace, 'readme.md')
const picture = path.join(workspace, 'picture.png')
const spaced = path.join(workspace, 'space file.txt')
const secret = path.join(workspace, 'secret.txt')
const outsideFile = path.join(outside, 'external.txt')
const outsideUnlisted = path.join(outside, 'not-listed.txt')
fs.writeFileSync(readme, '# Demo\n\nline two\nline three\nline four\n', 'utf8')
fs.writeFileSync(picture, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]))
fs.writeFileSync(spaced, 'file name with spaces\n', 'utf8')
fs.writeFileSync(secret, 'must-not-leak\n', 'utf8')
fs.writeFileSync(outsideFile, 'explicitly linked outside file\n', 'utf8')
fs.writeFileSync(outsideUnlisted, 'must-not-be-readable-either\n', 'utf8')

const toForward = (value) => value.replace(/\\/g, '/')
const userText = '看一下 [报告](<readme.md#L2-L3>)。'
const assistantText = [
  '打开 [说明文档](<readme.md#L2-L3>)，或者 [外部记录](<' + toForward(outsideFile) + '>)。',
  '图片：' + toForward(picture),
  '带空格的文本：`space file.txt`',
  '普通链接 [网站](https://example.com/) 不是文件。',
  '不存在的路径：' + toForward(path.join(workspace, 'does-not-exist.txt')),
].join('\n\n')

const records = [
  { type: 'user/message', seq: 1, time: 1000, data: { id: 'u-file', content: [{ type: 'text', text: userText }], source: { kind: 'user' } } },
  { type: 'assistant/message', seq: 2, time: 2000, data: { message: { id: 'a-file', role: 'assistant', content: [{ type: 'text', text: assistantText }] } } },
]
const fakeController = {
  async list() {
    return { items: [{ sessionId: 'sess-files', updatedAt: 9000, running: false, blank: false, agentAvailable: true, cwd: workspace, projections: { values: { title: '文件链接测试' } } }] }
  },
  async state() { return { running: false, active: true, pendingInput: [], queue: [], cursor: 2 } },
  async events() { return { records: records.map((event) => ({ type: 'event', event })), hasMore: false, cursor: 2 } },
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
  // Pure parser check: local links, line anchors, relative names and external paths.
  const pure = scanFileReferences([
    { id: 'p1', text: '先看 [文档](<readme.md#L2-L3>)，再看 [外部](' + outsideFile + ')，以及 `' + path.basename(spaced) + '`。' },
  ], workspace)
  assert.equal(pure[0].fileRefs.length, 3)
  assert.equal(pure[0].fileRefs[0].lineStart, 2)
  assert.equal(pure[0].fileRefs[0].lineEnd, 3)
  assert.equal(pure[0].fileRefs[1].name, 'external.txt')
  assert.equal(pure[0].fileRefs[2].name, 'space file.txt')
  passed += 1
  console.log('PASS parser finds local links, anchors, inline-code names and external references')

  bridge = new Bridge({
    controller: fakeController,
    config: { port: 48821, adminPort: 48822, stateDir, serverName: 'File Test PC', host: '127.0.0.1' },
    rootDir: path.join(root, 'plugin'),
    version: '1.1.4-test',
    dshVersion: '0.3.0-test',
  })
  await bridge.start()
  const base = 'http://127.0.0.1:48821'
  const adminBase = 'http://127.0.0.1:48822'
  const adminHeaders = { 'Content-Type': 'application/json', 'X-DSHP-Admin': '1' }
  const admin = async (pathname, options = {}) => {
    const response = await fetch(adminBase + pathname, { ...options, headers: { ...adminHeaders, ...(options.headers || {}) } })
    return { response, body: await response.json() }
  }
  const pairCode = await admin('/api/admin/pair-code', { method: 'POST', body: '{}' })
  const pairedResponse = await fetch(base + '/api/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: pairCode.body.code, deviceName: 'File Test Phone' }) })
  const paired = await pairedResponse.json()
  assert.equal(pairedResponse.status, 200)
  const auth = { Authorization: `Bearer ${paired.token}` }
  const detailResponse = await fetch(base + '/api/sessions/sess-files', { headers: auth })
  const detail = await detailResponse.json()
  assert.equal(detailResponse.status, 200)
  const user = detail.messages.find((message) => message.id === 'u-file')
  const assistant = detail.messages.find((message) => message.id === 'a-file')
  assert.equal(user.fileRefs.length, 1)
  assert.equal(user.fileRefs[0].name, 'readme.md')
  assert.equal(user.fileRefs[0].lineStart, 2)
  assert.equal(user.fileRefs[0].lineEnd, 3)
  assert.deepEqual(assistant.fileRefs.map((ref) => ref.name).sort(), ['external.txt', 'picture.png', 'readme.md', 'space file.txt'].sort())
  assert.ok(!assistant.fileRefs.some((ref) => ref.name === 'secret.txt'))
  assert.ok(assistant.fileRefs.find((ref) => ref.name === 'external.txt').path === fs.realpathSync.native(outsideFile))
  passed += 1
  console.log('PASS session detail attaches fileRefs for existing local links and raw paths only')

  const fileUrl = (target) => base + '/api/sessions/sess-files/file?path=' + encodeURIComponent(target)
  await test('file endpoint requires a paired device token', async () => {
    const response = await fetch(fileUrl(readme))
    assert.equal(response.status, 401)
  })
  await test('referenced text file streams with safe headers and exact bytes', async () => {
    const response = await fetch(fileUrl(fs.realpathSync.native(readme)), { headers: auth })
    assert.equal(response.status, 200)
    assert.match(response.headers.get('content-type'), /^text\/markdown/)
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
    assert.match(response.headers.get('content-security-policy'), /sandbox/)
    assert.equal(response.headers.get('cache-control'), 'private, no-store')
    assert.equal(await response.text(), fs.readFileSync(readme, 'utf8'))
  })
  await test('explicitly referenced outside-workspace file is readable; unreferenced files are not', async () => {
    const external = await fetch(fileUrl(fs.realpathSync.native(outsideFile)), { headers: auth })
    assert.equal(external.status, 200)
    assert.equal(await external.text(), 'explicitly linked outside file\n')
    const blockedWorkspaceFile = await fetch(fileUrl(fs.realpathSync.native(secret)), { headers: auth })
    assert.equal(blockedWorkspaceFile.status, 403)
    assert.equal((await blockedWorkspaceFile.json()).error, 'file_not_authorized')
    const blockedUnreferencedOutside = await fetch(fileUrl(fs.realpathSync.native(outsideUnlisted)), { headers: auth })
    assert.equal(blockedUnreferencedOutside.status, 403)
  })
  await test('binary image and files with spaces are served intact; traversal cannot bypass grants', async () => {
    const image = await fetch(fileUrl(fs.realpathSync.native(picture)), { headers: auth })
    assert.equal(image.status, 200)
    assert.equal(image.headers.get('content-type'), 'image/png')
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), fs.readFileSync(picture))
    const spacedFile = await fetch(fileUrl(fs.realpathSync.native(spaced)), { headers: auth })
    assert.equal(spacedFile.status, 200)
    assert.equal(await spacedFile.text(), 'file name with spaces\n')
    const traversal = await fetch(fileUrl(path.join(workspace, '..', 'outside', 'external.txt')) + '&x=1', { headers: auth })
    assert.equal(traversal.status, 200, 'canonicalization keeps the explicitly granted outside file working')
    const existingButUngranted = await fetch(fileUrl(path.join(workspace, '..', 'outside', 'not-listed.txt')), { headers: auth })
    assert.equal(existingButUngranted.status, 403)
    const fake = await fetch(fileUrl(path.join(workspace, '..', 'outside', 'never-linked.txt')), { headers: auth })
    assert.equal(fake.status, 404)
    const post = await fetch(fileUrl(fs.realpathSync.native(readme)), { method: 'POST', headers: auth })
    assert.equal(post.status, 405)
    const missing = await fetch(fileUrl(path.join(workspace, 'missing.txt')), { headers: auth })
    assert.equal(missing.status, 404)
  })
  console.log(`\n${passed} file access checks passed`)
} finally {
  try { await bridge?.close() } catch {}
  try { fs.rmSync(tmp, { recursive: true, force: true }) } catch {}
}
