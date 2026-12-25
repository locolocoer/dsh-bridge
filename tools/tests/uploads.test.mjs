import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Bridge } from '../../plugin/src/bridge.js'
import { normalizeRecords } from '../../plugin/src/normalize.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-pocket-uploads-test-'))
const stateDir = path.join(tmp, 'state')
fs.mkdirSync(stateDir, { recursive: true })

const sessionId = 'sess-upload'
const staged = new Map()
let receiptCounter = 0
const uploadsSeen = []
const prompts = []
const sessionRecords = []
let seq = 1

function digest(buffer) { return 'sha256:' + crypto.createHash('sha256').update(buffer).digest('hex') }
async function collect(iterable) {
  const chunks = []
  for await (const chunk of iterable) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks)
}
const fileUploads = {
  async uploadStream({ sessionId: sid, data, name }) {
    const buffer = await collect(data)
    uploadsSeen.push({ kind: 'file', sessionId: sid, name, bytes: buffer.length })
    const receiptId = 'receipt-file-' + (++receiptCounter)
    const file = { attachmentId: digest(buffer), name: name || 'file', bytes: buffer.length }
    staged.set(receiptId, { sessionId: sid, type: 'file', attachment: file, buffer })
    return { receiptId, file }
  },
  async uploadImageStream({ sessionId: sid, data, mediaType, name }) {
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(mediaType)) {
      throw Object.assign(new Error('unsupported image'), { code: 'session/attachment-invalid' })
    }
    const buffer = await collect(data)
    uploadsSeen.push({ kind: 'image', sessionId: sid, name, mediaType, bytes: buffer.length })
    const receiptId = 'receipt-image-' + (++receiptCounter)
    const image = { attachmentId: digest(buffer), mediaType, bytes: buffer.length, width: 4, height: 3, name: name || 'image.png' }
    staged.set(receiptId, { sessionId: sid, type: 'image', attachment: image, buffer })
    return { receiptId, image }
  },
}
const attachments = {
  async readImage(ref) {
    for (const entry of staged.values()) {
      if (entry.type === 'image' && entry.attachment.attachmentId === ref.attachmentId) {
        return { ref: entry.attachment, data: new Uint8Array(entry.buffer) }
      }
    }
    throw new Error('image not stored')
  },
  async *readFileStream(ref) {
    for (const entry of staged.values()) {
      if (entry.type === 'file' && entry.attachment.attachmentId === ref.attachmentId) {
        yield new Uint8Array(entry.buffer)
        return
      }
    }
    throw new Error('file not stored')
  },
}
const fakeController = {
  async list() {
    return { items: [{ sessionId, updatedAt: Date.now(), running: false, blank: false, agentAvailable: true, cwd: tmp, projections: { values: { title: '上传测试' } } }] }
  },
  async state() { return { running: false, active: true, pendingInput: [], queue: [], cursor: seq } },
  async events() { return { records: sessionRecords.map((event) => ({ type: 'event', event })), hasMore: false, cursor: seq } },
  async prompt(request) {
    prompts.push(request)
    const content = request.content.map((part) => {
      if (part.type === 'text') return part
      if (part.type !== 'file') throw new Error('unexpected prompt part')
      const entry = staged.get(part.receiptId)
      if (!entry || entry.sessionId !== request.sessionId) throw new Error('receipt is not staged for this session')
      return entry.type === 'image'
        ? { type: 'image', attachment: entry.attachment }
        : { type: 'file', attachment: entry.attachment }
    })
    sessionRecords.push({
      type: 'user/message',
      seq: seq++,
      time: Date.now(),
      data: { id: 'u-upload-' + prompts.length, content, source: { kind: 'user', rpcId: request.requestId } },
    })
    return { accepted: true }
  },
  async cancel() { return { accepted: true } },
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
    fileUploads,
    attachments,
    config: { port: 48841, adminPort: 48842, stateDir, serverName: 'Upload Test PC', host: '127.0.0.1' },
    rootDir: path.join(root, 'plugin'),
    version: '1.1.5-test',
    dshVersion: '0.3.0-test',
    maxUploadBytes: 1024,
    maxImageUploadBytes: 512,
  })
  await bridge.start()
  const base = 'http://127.0.0.1:48841'
  const adminBase = 'http://127.0.0.1:48842'
  const adminHeaders = { 'Content-Type': 'application/json', 'X-DSHP-Admin': '1' }
  const pairCode = await (await fetch(adminBase + '/api/admin/pair-code', { method: 'POST', headers: adminHeaders, body: '{}' })).json()
  const paired = await (await fetch(base + '/api/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: pairCode.code, deviceName: 'Upload Test Phone' }) })).json()
  const auth = { Authorization: `Bearer ${paired.token}` }
  const binaryHeaders = { ...auth, 'Content-Type': 'application/octet-stream' }
  const uploadUrl = (name, kind, mediaType) => base + `/api/sessions/${sessionId}/uploads?name=${encodeURIComponent(name)}&kind=${kind}` + (mediaType ? '&mediaType=' + encodeURIComponent(mediaType) : '')
  const uploadFile = async (name, buffer) => fetch(uploadUrl(name, 'file'), { method: 'POST', headers: binaryHeaders, body: buffer })
  const uploadImage = async (name, buffer, mediaType = 'image/png') => fetch(uploadUrl(name, 'image', mediaType), { method: 'POST', headers: binaryHeaders, body: buffer })
  const fileBuffer = Buffer.from('hello upload\n', 'utf8')
  const imageBuffer = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
  const fileUpload = await uploadFile('我的 文档.txt', fileBuffer)
  const fileUploadData = await fileUpload.json()
  const imageUpload = await uploadImage('图 片.png', imageBuffer)
  const imageUploadData = await imageUpload.json()
  const fileReceipt = fileUploadData.receiptId
  const imageReceipt = imageUploadData.receiptId
  let fileAttachmentId = ''
  let imageAttachmentId = ''

  await test('upload endpoints are authenticated and return feature flags', async () => {
    const me = await (await fetch(base + '/api/me', { headers: auth })).json()
    assert.equal(me.features.uploads, true)
    assert.equal(me.features.attachments, true)
    assert.equal((await fetch(uploadUrl('noauth.txt', 'file'), { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: fileBuffer })).status, 401)
  })
  await test('binary file upload streams exact bytes and returns a session-scoped receipt', async () => {
    assert.equal(fileUpload.status, 200, JSON.stringify(fileUploadData))
    assert.match(fileReceipt, /^receipt-file-/)
    assert.equal(fileUploadData.upload.type, 'file')
    assert.equal(fileUploadData.upload.bytes, fileBuffer.length)
    assert.equal(uploadsSeen[0].bytes, fileBuffer.length)
    assert.equal(uploadsSeen[0].name, '我的 文档.txt')
    assert.equal((await uploadFile('x.txt', fileBuffer)).status, 200)
    const wrongType = await fetch(uploadUrl('x.txt', 'file'), { method: 'POST', headers: { ...auth, 'Content-Type': 'text/plain' }, body: fileBuffer })
    assert.equal(wrongType.status, 415)
  })
  await test('image upload uses DSH image admission and rejects unsupported media types', async () => {
    assert.equal(imageUpload.status, 200, JSON.stringify(imageUploadData))
    assert.match(imageReceipt, /^receipt-image-/)
    assert.equal(imageUploadData.upload.type, 'image')
    assert.equal(imageUploadData.upload.mediaType, 'image/png')
    assert.equal(imageUploadData.upload.width, 4)
    assert.equal(imageUploadData.upload.height, 3)
    assert.equal(uploadsSeen[1].mediaType, 'image/png')
    assert.equal((await uploadImage('bad.heic', imageBuffer, 'image/heic')).status, 400)
    assert.equal((await uploadImage('bad.png', imageBuffer, 'image/svg+xml')).status, 400)
    assert.equal((await uploadFile('too-big.bin', Buffer.alloc(1025))).status, 413)
    assert.equal((await uploadImage('too-big.png', Buffer.alloc(513))).status, 413)
  })
  await test('prompt resolves upload receipts to durable file/image attachment blocks', async () => {
    const before = prompts.length
    const empty = await fetch(base + `/api/sessions/${sessionId}/messages`, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ text: '', receipts: [] }) })
    assert.equal(empty.status, 400)
    const invalid = await fetch(base + `/api/sessions/${sessionId}/messages`, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ receipts: ['bad receipt'] }) })
    assert.equal(invalid.status, 400)
    const tooMany = await fetch(base + `/api/sessions/${sessionId}/messages`, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ receipts: Array.from({ length: 21 }, (_, index) => 'receipt-extra-' + index) }) })
    assert.equal(tooMany.status, 400)

    const response = await fetch(base + `/api/sessions/${sessionId}/messages`, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ text: '', receipts: [fileReceipt, imageReceipt], requestId: 'req-upload-1', mode: 'queue' }) })
    const result = await response.json()
    assert.equal(response.status, 200, JSON.stringify(result))
    assert.equal(result.accepted, true)
    assert.equal(result.attachmentCount, 2)
    assert.equal(prompts.length, before + 1)
    assert.deepEqual(prompts[before].content, [{ type: 'file', receiptId: fileReceipt }, { type: 'file', receiptId: imageReceipt }])
    assert.deepEqual(sessionRecords.at(-1).data.content.map((part) => part.type), ['file', 'image'])
    fileAttachmentId = sessionRecords.at(-1).data.content[0].attachment.attachmentId
    imageAttachmentId = sessionRecords.at(-1).data.content[1].attachment.attachmentId

    const extra = await uploadFile('说明.md', Buffer.from('# 附件\n', 'utf8'))
    const extraReceipt = (await extra.json()).receiptId
    const withText = await fetch(base + `/api/sessions/${sessionId}/messages`, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ text: '请读取附件', receipts: [extraReceipt], requestId: 'req-upload-2' }) })
    assert.equal(withText.status, 200)
    assert.deepEqual(prompts.at(-1).content, [{ type: 'text', text: '请读取附件' }, { type: 'file', receiptId: extraReceipt }])
  })
  await test('session transcript exposes attachment metadata and stable signed image URLs', async () => {
    const first = await (await fetch(base + `/api/sessions/${sessionId}`, { headers: auth })).json()
    const firstMessage = first.messages.find((message) => message.id === 'u-upload-1')
    const secondMessage = first.messages.find((message) => message.id === 'u-upload-2')
    assert.equal(firstMessage.hasText, false)
    assert.equal(firstMessage.attachments.length, 2)
    assert.deepEqual(firstMessage.attachments.map((item) => item.type), ['file', 'image'])
    assert.equal(firstMessage.attachments[0].kind, 'text')
    assert.equal(firstMessage.attachments[0].name, '我的 文档.txt')
    assert.equal(firstMessage.attachments[1].kind, 'image')
    assert.equal(firstMessage.attachments[1].width, 4)
    assert.equal(firstMessage.attachments[1].height, 3)
    const url = firstMessage.attachments[1].url
    assert.ok(url.startsWith(`/api/sessions/${sessionId}/attachments/image?`))
    assert.match(url, /signature=/)
    assert.equal(secondMessage.hasText, true)
    assert.equal(secondMessage.attachments.length, 1)
    const second = await (await fetch(base + `/api/sessions/${sessionId}`, { headers: auth })).json()
    assert.equal(second.messages.find((message) => message.id === 'u-upload-1').attachments[1].url, url, 'stable URL keeps chatSignature stable across refreshes')
  })
  await test('signed image URL works without an Authorization header; tampering fails', async () => {
    const response = await fetch(base + `/api/sessions/${sessionId}`, { headers: auth })
    const message = (await response.json()).messages.find((item) => item.id === 'u-upload-1')
    const url = message.attachments[1].url
    const image = await fetch(base + url)
    assert.equal(image.status, 200)
    assert.equal(image.headers.get('content-type'), 'image/png')
    assert.equal(image.headers.get('x-content-type-options'), 'nosniff')
    assert.match(image.headers.get('content-security-policy'), /sandbox/)
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), imageBuffer)
    const tampered = url.replace(/signature=.*/, 'signature=not-a-valid-signature')
    assert.equal((await fetch(base + tampered)).status, 401)
    assert.equal((await fetch(base + url, { method: 'HEAD' })).status, 200)
  })
  await test('file attachment bytes require the device token and only granted ids are served', async () => {
    const url = base + `/api/sessions/${sessionId}/attachments/file?attachmentId=${encodeURIComponent(fileAttachmentId)}`
    assert.equal((await fetch(url)).status, 401)
    const response = await fetch(url, { headers: auth })
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('content-type'), 'text/plain; charset=utf-8')
    assert.equal(await response.text(), 'hello upload\n')
    const head = await fetch(url, { method: 'HEAD', headers: auth })
    assert.equal(head.status, 200)
    assert.equal((await head.text()).length, 0)
    const unknown = await fetch(base + `/api/sessions/${sessionId}/attachments/file?attachmentId=${encodeURIComponent('sha256:unknown')}`, { headers: auth })
    assert.equal(unknown.status, 403)
    const wrongKind = await fetch(base + `/api/sessions/${sessionId}/attachments/image?attachmentId=${encodeURIComponent(fileAttachmentId)}`, { headers: auth })
    assert.equal(wrongKind.status, 404)
  })
  await test('normalizer preserves attachment details while keeping legacy image/file counts', async () => {
    const normalized = normalizeRecords(sessionRecords)
    const first = normalized.messages.find((message) => message.id === 'u-upload-1')
    assert.equal(first.images, 1)
    assert.equal(first.files, 1)
    assert.equal(first.attachments.length, 2)
    assert.equal(first.text, '[图片] [文件：我的 文档.txt]')
    assert.equal(first.hasText, false)
  })
  console.log(`\n${passed} upload/attachment checks passed`)
} finally {
  try { await bridge?.close() } catch {}
  try { fs.rmSync(tmp, { recursive: true, force: true }) } catch {}
}
