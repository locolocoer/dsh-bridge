// End-to-end phone flow for selecting files/images in the composer, uploading
// them through an isolated test Bridge, sending them with a prompt, and viewing
// the durable DSH attachment blocks returned in the session transcript.
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Bridge } from '../plugin/src/bridge.js'
import { launchEdge, closeEdge, sleep } from './cdp.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const screenshots = path.join(root, 'screenshots')
const profile = path.join(root, '.edge-profile-upload')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-pocket-upload-ui-'))
const sessionId = 'sess-upload-ui'
const staged = new Map()
const prompts = []
const records = []
let receiptCounter = 0
let seq = 1

const digest = (buffer) => 'sha256:' + crypto.createHash('sha256').update(buffer).digest('hex')
async function collect(iterable) {
  const chunks = []
  for await (const chunk of iterable) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks)
}
const fileUploads = {
  async uploadStream({ sessionId: sid, data, name }) {
    const buffer = await collect(data)
    if (String(name || '').includes('reject')) throw Object.assign(new Error('File was rejected by test DSH.'), { code: 'session/attachment-invalid' })
    const receiptId = 'receipt-ui-file-' + (++receiptCounter)
    const file = { attachmentId: digest(buffer), name: name || 'file.txt', bytes: buffer.length }
    staged.set(receiptId, { sessionId: sid, type: 'file', attachment: file, buffer })
    return { receiptId, file }
  },
  async uploadImageStream({ sessionId: sid, data, mediaType, name }) {
    const buffer = await collect(data)
    const receiptId = 'receipt-ui-image-' + (++receiptCounter)
    const image = { attachmentId: digest(buffer), mediaType, bytes: buffer.length, width: 4, height: 3, name: name || 'image.png' }
    staged.set(receiptId, { sessionId: sid, type: 'image', attachment: image, buffer })
    return { receiptId, image }
  },
}
const attachments = {
  async readImage(ref) {
    for (const entry of staged.values()) {
      if (entry.type === 'image' && entry.attachment.attachmentId === ref.attachmentId) return { ref: entry.attachment, data: new Uint8Array(entry.buffer) }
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
    return { items: [{ sessionId, updatedAt: Date.now(), running: false, blank: false, agentAvailable: true, cwd: tmp, projections: { values: { title: '手机上传测试' } } }] }
  },
  async state() { return { running: false, active: true, pendingInput: [], queue: [], cursor: seq } },
  async events() { return { records: records.map((event) => ({ type: 'event', event })), hasMore: false, cursor: seq } },
  async prompt(request) {
    prompts.push(request)
    const content = request.content.map((part) => {
      if (part.type === 'text') return part
      const entry = staged.get(part.receiptId)
      if (!entry || entry.sessionId !== request.sessionId) throw new Error('receipt not staged for session')
      return entry.type === 'image'
        ? { type: 'image', attachment: entry.attachment }
        : { type: 'file', attachment: entry.attachment }
    })
    records.push({ type: 'user/message', seq: seq++, time: Date.now(), data: { id: 'u-ui-' + prompts.length, content, source: { kind: 'user', rpcId: request.requestId } } })
    return { accepted: true }
  },
  async cancel() { return { accepted: true } },
}

const port = 48851
const adminPort = 48852
const base = `http://127.0.0.1:${port}`
const adminBase = `http://127.0.0.1:${adminPort}`
let bridge
let page
let failure = null

function check(condition, label) {
  if (!condition) throw new Error(`check failed: ${label}`)
  console.log(`ok  ${label}`)
}
async function attachFiles(specs) {
  const encoded = specs.map((item) => ({ name: item.name, type: item.type, b64: item.buffer.toString('base64') }))
  const result = await page.evaluate(`(() => {
    const dt = new DataTransfer();
    for (const item of ${JSON.stringify(encoded)}) {
      const raw = atob(item.b64);
      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
      dt.items.add(new File([bytes], item.name, { type: item.type }));
    }
    const input = document.getElementById('fileInput');
    input.files = dt.files;
    const count = input.files.length;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return count;
  })()`)
  if (result !== specs.length) throw new Error(`expected to attach ${specs.length} files, got ${result}`)
  await sleep(80)
}

try {
  const imageBuffer = fs.readFileSync(path.join(screenshots, '12-sessions-dark.png'))
  const fileBuffer = Buffer.from('这是从手机上传的文件。\n第二行。\n', 'utf8')
  bridge = new Bridge({
    controller: fakeController,
    fileUploads,
    attachments,
    config: { port, adminPort, stateDir: path.join(tmp, 'state'), serverName: 'Upload UI PC', host: '127.0.0.1' },
    rootDir: path.join(root, 'plugin'),
    version: '1.1.6-test',
    dshVersion: '0.3.0-test',
  })
  await bridge.start()
  const pair = await (await fetch(adminBase + '/api/admin/pair-code', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DSHP-Admin': '1' }, body: '{}' })).json()

  page = await launchEdge({ port: 9365, profile })
  await page.setupMobile()
  await page.navigate(`${base}/m/#pair=${encodeURIComponent(pair.code)}`, 300)
  await page.waitFor("!document.querySelector('#listView').hidden", { timeout: 20000 })
  await page.waitFor("document.querySelector('.session-card') !== null", { timeout: 15000 })
  await page.waitFor("!document.querySelector('#toast').classList.contains('is-visible')", { timeout: 5000 })
  await page.evaluate("document.querySelector('.session-card').click()")
  await page.waitFor("!document.querySelector('#chatView').hidden", { timeout: 10000 })
  await page.waitFor("document.querySelector('#composerInput') !== null", { timeout: 10000 })
  await sleep(300)

  const attachInfo = await page.evaluate("(() => { const button = document.getElementById('attachBtn'); const rect = button.getBoundingClientRect(); return { w: Math.round(rect.width), h: Math.round(rect.height), label: button.getAttribute('aria-label'), disabled: button.disabled } })()")
  check(attachInfo.w >= 44 && attachInfo.h >= 44 && attachInfo.label && attachInfo.label.includes('添加'), 'composer attach button is 44×44 with an accessible name')

  // A rejected upload must leave "上传中… 99%" immediately, show a retry state and keep sending disabled.
  await attachFiles([{ name: 'reject.txt', type: 'text/plain', buffer: Buffer.from('reject me', 'utf8') }])
  await page.waitFor("document.querySelector('.composer-attachment.is-error') !== null", { timeout: 12000 })
  const errorState = await page.evaluate("(() => { const item = document.querySelector('.composer-attachment.is-error'); return { text: item ? item.innerText : '', sendDisabled: document.getElementById('sendBtn').disabled } })()")
  check(errorState.text.includes('上传失败') && errorState.text.includes('点按重试') && errorState.sendDisabled, 'failed upload exits uploading state, shows a retry affordance and blocks sending')
  await page.click('.composer-attachment [data-draft-remove]')
  await page.waitFor("document.querySelectorAll('.composer-attachment').length === 0", { timeout: 5000 })
  page.consoleErrors = page.consoleErrors.filter((line) => !line.includes('uploads?name=reject.txt'))

  await page.fill('#composerInput', '看看这些附件')
  await attachFiles([
    { name: '手机笔记.txt', type: 'text/plain', buffer: fileBuffer },
    { name: '手机截图.png', type: 'image/png', buffer: imageBuffer },
  ])
  await page.waitFor("document.querySelectorAll('.composer-attachment').length === 2", { timeout: 5000 })
  await page.waitFor("[...document.querySelectorAll('.composer-attachment [data-draft-progress]')].every((el) => el.textContent === '已就绪')", { timeout: 20000 })
  const draftInfo = await page.evaluate("(() => { const attachments = [...document.querySelectorAll('.composer-attachment')]; const remove = document.querySelector('.attachment-remove'); const rect = remove.getBoundingClientRect(); return { labels: attachments.map((el) => el.querySelector('strong').textContent), previews: attachments.filter((el) => el.querySelector('img')).length, removeW: Math.round(rect.width), removeH: Math.round(rect.height), removeLabel: remove.getAttribute('aria-label'), sendDisabled: document.getElementById('sendBtn').disabled } })()")
  check(draftInfo.labels.join('|').includes('手机笔记.txt') && draftInfo.labels.join('|').includes('手机截图.png'), 'selected file and image are listed in the composer attachment row')
  check(draftInfo.previews === 1, 'selected image has a local thumbnail in the composer')
  check(draftInfo.removeW >= 44 && draftInfo.removeH >= 44 && draftInfo.removeLabel.includes('移除'), 'attachment remove button is 44×44 and labelled')
  check(draftInfo.sendDisabled === false, 'send becomes enabled when an attachment is ready')
  await page.waitFor("!document.querySelector('#toast').classList.contains('is-visible')", { timeout: 8000 })
  await sleep(200)
  await page.screenshot(path.join(screenshots, '16-composer-attachments.png'))
  console.log('screenshot 16-composer-attachments.png')

  await page.click('#sendBtn')
  await page.waitFor("document.querySelectorAll('#composerAttachments .composer-attachment').length === 0", { timeout: 10000 })
  await page.waitFor("document.querySelector('.attachment-image-thumb') !== null", { timeout: 15000 })
  await page.waitFor("document.querySelector('.attachment-image-thumb').naturalWidth > 0", { timeout: 15000 })
  await page.waitFor("document.querySelectorAll('.msg-row.user .attachment-tray .file-chip:not(.is-pending)').length === 1", { timeout: 15000 })
  const firstPrompt = prompts[0]
  check(Boolean(firstPrompt) && firstPrompt.content[0].type === 'text' && firstPrompt.content[0].text === '看看这些附件' && firstPrompt.content.filter((part) => part.type === 'file').length === 2, 'sendPrompt carries typed text plus both upload receipts')
  check(records[0].data.content.some((part) => part.type === 'image') && records[0].data.content.some((part) => part.type === 'file'), 'fake DSH admits the uploads as durable image and file blocks')
  const sentInfo = await page.evaluate("(() => { const row = [...document.querySelectorAll('.msg-row.user')].find((el) => el.querySelector('.attachment-image-thumb')); return { bubbles: [...row.querySelectorAll('.user-bubble')].map((el) => el.textContent), chips: [...row.querySelectorAll('.attachment-tray .file-chip')].map((el) => el.querySelector('strong').textContent), hasImage: Boolean(row.querySelector('img.attachment-image-thumb')) } })()")
  check(sentInfo.bubbles.includes('看看这些附件') && sentInfo.hasImage && sentInfo.chips.includes('手机笔记.txt'), 'sent message shows text, inline image thumbnail and file card')
  await sleep(250)
  await page.screenshot(path.join(screenshots, '17-sent-attachments.png'))
  console.log('screenshot 17-sent-attachments.png')

  await page.evaluate("document.querySelector('.attachment-image-button').click()")
  await page.waitFor("!document.getElementById('fileViewer').hidden", { timeout: 5000 })
  await page.waitFor("document.querySelector('#fileViewerBody .file-image') !== null", { timeout: 10000 })
  await page.waitFor("document.querySelector('#fileViewerBody .file-image').naturalWidth > 0", { timeout: 10000 })
  check(await page.evaluate("document.querySelector('#fileViewerTitle').textContent === '手机截图.png' && document.querySelector('#fileViewerBody').innerText.includes('会话附件')"), 'uploaded image opens in the authenticated attachment viewer')
  await page.click('#fileViewerCloseBtn')
  await page.waitFor("document.getElementById('fileViewer').hidden", { timeout: 5000 })

  const clickedFile = await page.evaluate("(() => { const chip = [...document.querySelectorAll('.msg-row.user .attachment-tray .file-chip')].find((el) => el.querySelector('strong').textContent === '手机笔记.txt'); if (!chip) return false; chip.click(); return true })()")
  check(clickedFile, 'sent file attachment card is clickable')
  await page.waitFor("document.querySelector('#fileViewerBody .file-source') !== null", { timeout: 10000 })
  check(await page.evaluate("document.querySelector('#fileViewerBody .file-source').innerText.includes('这是从手机上传的文件')"), 'uploaded text file previews through the attachment endpoint')
  await sleep(180)
  await page.screenshot(path.join(screenshots, '18-attachment-preview.png'))
  console.log('screenshot 18-attachment-preview.png')
  await page.click('#fileViewerCloseBtn')
  await page.waitFor("document.getElementById('fileViewer').hidden", { timeout: 5000 })

  // Attachment-only message: no text bubble/placeholder, send enabled without typing.
  const secondBuffer = Buffer.from('第二个仅附件消息。\n', 'utf8')
  await attachFiles([{ name: '纯附件.txt', type: 'text/plain', buffer: secondBuffer }])
  await page.waitFor("document.querySelectorAll('.composer-attachment').length === 1", { timeout: 5000 })
  await page.waitFor("document.querySelector('.composer-attachment [data-draft-progress]').textContent === '已就绪'", { timeout: 15000 })
  check(await page.evaluate("document.getElementById('composerInput').value.length === 0 && !document.getElementById('sendBtn').disabled"), 'attachment-only message can be sent without text')
  await page.click('#sendBtn')
  await page.waitFor("document.querySelectorAll('.msg-row.user').length >= 2", { timeout: 15000 })
  await page.waitFor("document.querySelectorAll('.msg-row.user').length === 2 && !document.querySelector('.msg-row.user .file-chip.is-pending')", { timeout: 15000 })
  const secondRow = await page.evaluate("(() => { const row = document.querySelectorAll('.msg-row.user')[1]; return { bubbles: row.querySelectorAll('.user-bubble').length, chips: [...row.querySelectorAll('.attachment-tray .file-chip')].map((el) => el.querySelector('strong').textContent) } })()")
  check(secondRow.bubbles === 0 && secondRow.chips.includes('纯附件.txt'), 'attachment-only message renders without a placeholder text bubble')
  check(prompts.length === 2 && prompts[1].content.length === 1 && prompts[1].content[0].type === 'file', 'attachment-only prompt contains only the upload receipt')

  console.log('JS exceptions:', JSON.stringify(page.errors))
  console.log('console errors:', JSON.stringify(page.consoleErrors))
  if (page.errors.length || page.consoleErrors.length) throw new Error('browser errors during upload flow')
  console.log('\nUPLOAD FLOW PASSED')
} catch (error) {
  failure = error
  console.error('UPLOAD FLOW FAILED:', error.stack || error)
  try { console.error('page text:', (await page.text('#app')).slice(0, 1800)) } catch {}
  try { console.error('JS exceptions:', JSON.stringify(page?.errors)) } catch {}
  try { console.error('console errors:', JSON.stringify(page?.consoleErrors)) } catch {}
} finally {
  try { if (page) await closeEdge(page) } catch {}
  try { fs.rmSync(profile, { recursive: true, force: true }) } catch {}
  try { await bridge?.close() } catch {}
  try { fs.rmSync(tmp, { recursive: true, force: true }) } catch {}
}
if (failure) process.exit(1)
