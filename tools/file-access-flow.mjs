// End-to-end phone flow for local files referenced inside DSH messages.
// Runs an isolated test Bridge (no production ports or real DSH session touched),
// renders the real mobile UI in Edge, opens file cards and previews text/image/binary files.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Bridge } from '../plugin/src/bridge.js'
import { launchEdge, closeEdge, sleep } from './cdp.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const screenshots = path.join(root, 'screenshots')
const profile = path.join(root, '.edge-profile-files')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-pocket-file-ui-'))
const workspace = path.join(tmp, 'workspace')
const outside = path.join(tmp, 'outside')
fs.mkdirSync(workspace, { recursive: true })
fs.mkdirSync(outside, { recursive: true })
const readme = path.join(workspace, 'readme.md')
const preview = path.join(workspace, 'preview.png')
const archive = path.join(workspace, 'data.zip')
const external = path.join(outside, 'external.txt')
fs.writeFileSync(readme, '# 聊天文件预览\n\n第一段：这是一份在聊天中引用的 Markdown 文档。\n\n- 支持 **标题** 与列表\n- 可以在手机内直接阅读\n\n## 第三段\n\n这一行会被 #L10-L11 的链接高亮定位。\n结束。\n', 'utf8')
fs.copyFileSync(path.join(screenshots, '12-sessions-dark.png'), preview)
fs.writeFileSync(archive, Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00, 0x08, 0x00]))
fs.writeFileSync(external, '这是一份位于工作区之外、但被聊天明确引用的记录文件。\n第二行。\n', 'utf8')
const toForward = (value) => value.replace(/\\/g, '/')

const userText = '先看说明：[readme.md](<readme.md#L10-L11>)'
const assistantText = [
  '文件已经准备好：',
  '',
  '- [说明文档](<readme.md>)',
  '- [截图](<preview.png>)',
  '- [外部记录](<' + toForward(external) + '>)',
  '- [下载包](<data.zip>)',
  '',
  '普通链接 [DSH 仓库](https://github.com/locolocoer/dsh-bridge) 不会被当成文件。',
].join('\n')
const records = [
  { type: 'user/message', seq: 1, time: Date.now() - 30000, data: { id: 'u-file-ui', content: [{ type: 'text', text: userText }], source: { kind: 'user' } } },
  { type: 'assistant/message', seq: 2, time: Date.now() - 20000, data: { message: { id: 'a-file-ui', role: 'assistant', content: [{ type: 'text', text: assistantText }] } } },
]
const fakeController = {
  async list() {
    return { items: [{ sessionId: 'sess-file-ui', updatedAt: Date.now(), running: false, blank: false, agentAvailable: true, cwd: workspace, projections: { values: { title: '聊天文件测试' } } }] }
  },
  async state() { return { running: false, active: true, pendingInput: [], queue: [], cursor: 2 } },
  async events() { return { records: records.map((event) => ({ type: 'event', event })), hasMore: false, cursor: 2 } },
}

const port = 48831
const adminPort = 48832
const base = `http://127.0.0.1:${port}`
const adminBase = `http://127.0.0.1:${adminPort}`
let bridge
let page
let failure = null

function check(condition, label) {
  if (!condition) throw new Error(`check failed: ${label}`)
  console.log(`ok  ${label}`)
}
async function chip(label) {
  const clicked = await page.evaluate(`(() => { const button = [...document.querySelectorAll('.file-chip')].find((item) => item.querySelector('strong').textContent === ${JSON.stringify(label)}); if (!button) return false; button.click(); return true })()`)
  if (!clicked) throw new Error(`file chip not found: ${label}`)
}

try {
  fs.mkdirSync(screenshots, { recursive: true })
  bridge = new Bridge({
    controller: fakeController,
    config: { port, adminPort, stateDir: path.join(tmp, 'state'), serverName: 'File UI PC', host: '127.0.0.1' },
    rootDir: path.join(root, 'plugin'),
    version: '1.1.6-test',
    dshVersion: '0.3.0-test',
  })
  await bridge.start()
  const pairResponse = await fetch(adminBase + '/api/admin/pair-code', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DSHP-Admin': '1' }, body: '{}' })
  const pair = await pairResponse.json()

  page = await launchEdge({ port: 9364, profile })
  await page.setupMobile()
  await page.navigate(`${base}/m/#pair=${encodeURIComponent(pair.code)}`, 300)
  await page.waitFor("!document.querySelector('#listView').hidden", { timeout: 20000 })
  await page.waitFor("document.querySelector('.session-card') !== null", { timeout: 15000 })
  await page.waitFor("!document.querySelector('#toast').classList.contains('is-visible')", { timeout: 5000 })
  await page.evaluate("document.querySelector('.session-card').click()")
  await page.waitFor("!document.querySelector('#chatView').hidden", { timeout: 10000 })
  await page.waitFor("document.querySelectorAll('.assistant-card').length > 0", { timeout: 15000 })
  await page.waitFor("document.querySelectorAll('.file-chip').length >= 5", { timeout: 15000 })
  await sleep(350)

  const chat = await page.evaluate("({ text: [...document.querySelectorAll('.assistant-card')].map((el) => el.innerText).join('\\n'), chips: [...document.querySelectorAll('.file-chip')].map((el) => ({ label: el.querySelector('strong').textContent, meta: el.querySelector('.file-chip-copy span').textContent })), rawLinkSyntax: document.querySelector('#chatInner').innerText.includes('](<') })")
  console.log('file chips:', JSON.stringify(chat.chips))
  check(chat.chips.length === 5, 'five local file references become tappable file cards')
  check(!chat.rawLinkSyntax, 'local Markdown links no longer appear as raw string syntax')
  check(chat.text.includes('说明文档') && chat.text.includes('DSH 仓库'), 'Markdown body and normal HTTPS links remain readable')
  check(chat.chips.some((item) => item.label === 'readme.md' && item.meta.includes('L10–L11')), 'line anchor is shown on the file card')
  const chipSizes = await page.evaluate("[...document.querySelectorAll('.file-chip')].map((el) => ({ w: Math.round(el.getBoundingClientRect().width), h: Math.round(el.getBoundingClientRect().height), label: el.getAttribute('aria-label') }))")
  check(chipSizes.every((item) => item.w >= 44 && item.h >= 44 && item.label), 'file cards meet the 44×44 touch target and have accessible names')
  await page.screenshot(path.join(screenshots, '13-chat-files.png'))
  console.log('screenshot 13-chat-files.png')

  // 1) Text with line highlight.
  await chip('readme.md')
  await page.waitFor("!document.querySelector('#fileViewer').hidden", { timeout: 5000 })
  await page.waitFor("document.querySelector('#fileViewerBody .file-source-line.is-target') !== null", { timeout: 10000 })
  const viewerButtons = await page.evaluate("[...document.querySelectorAll('#fileViewer button')].filter((el) => el.getClientRects().length > 0).map((el) => ({ w: Math.round(el.getBoundingClientRect().width), h: Math.round(el.getBoundingClientRect().height), label: el.getAttribute('aria-label') }))")
  check(viewerButtons.length === 2 && viewerButtons.every((item) => item.w >= 44 && item.h >= 44 && item.label), 'file viewer controls meet 44×44 and are labelled')
  const highlighted = await page.evaluate("[...document.querySelectorAll('#fileViewerBody .file-source-line.is-target')].map((el) => el.querySelector('.file-source-text').textContent)")
  check(highlighted.length === 2 && highlighted[0].includes('这一行会被'), 'L10–L11 anchor highlights exactly the linked source lines')
  check(await page.evaluate("document.querySelector('#fileViewerTitle').textContent === 'readme.md' && !document.querySelector('#fileViewerDownloadBtn').disabled"), 'viewer header shows file name and enables download')
  await sleep(200)
  await page.screenshot(path.join(screenshots, '14-file-text.png'))
  console.log('screenshot 14-file-text.png')
  await page.click('#fileViewerCloseBtn')
  await page.waitFor("document.querySelector('#fileViewer').hidden", { timeout: 5000 })

  // 2) Markdown rendered document.
  await chip('说明文档')
  await page.waitFor("document.querySelector('#fileViewerBody .file-document.assistant-card') !== null", { timeout: 10000 })
  check(await page.evaluate("document.querySelector('#fileViewerBody .file-document.assistant-card').innerText.includes('聊天文件预览')"), 'Markdown file renders as a document inside the app')
  await page.click('#fileViewerCloseBtn')
  await page.waitFor("document.querySelector('#fileViewer').hidden", { timeout: 5000 })

  // 3) Image preview.
  await chip('截图')
  await page.waitFor("document.querySelector('#fileViewerBody .file-image') !== null", { timeout: 10000 })
  await page.waitFor("document.querySelector('#fileViewerBody .file-image').naturalWidth > 0", { timeout: 8000 })
  check(await page.evaluate("document.querySelector('#fileViewerBody .file-image').naturalWidth > 0"), 'image file displays in the in-app viewer')
  await sleep(220)
  await page.screenshot(path.join(screenshots, '15-file-image.png'))
  console.log('screenshot 15-file-image.png')
  await page.click('#fileViewerCloseBtn')
  await page.waitFor("document.querySelector('#fileViewer').hidden", { timeout: 5000 })

  // 4) Outside-workspace file explicitly linked in the message.
  await chip('外部记录')
  await page.waitFor("document.querySelector('#fileViewerBody .file-source') !== null", { timeout: 10000 })
  check(await page.evaluate("document.querySelector('#fileViewerBody').innerText.includes('明确引用')"), 'explicitly referenced outside-workspace file opens')
  await page.click('#fileViewerCloseBtn')
  await page.waitFor("document.querySelector('#fileViewer').hidden", { timeout: 5000 })

  // 5) Non-previewable binary offers download.
  await chip('下载包')
  await page.waitFor("document.querySelector('#fileViewerBody .file-not-previewable') !== null", { timeout: 10000 })
  check(await page.evaluate("document.querySelector('#fileViewerBody').innerText.includes('暂不支持在手机内预览') && !document.querySelector('#fileViewerDownloadBtn').disabled"), 'archive shows a clear non-previewable state and keeps download available')
  await page.evaluate("window.DSHPocket = { platform: 'test', shareFile: function (options) { window.__lastShare = options; return Promise.resolve(true) } }")
  await page.click('#fileViewerDownloadBtn')
  await sleep(150)
  const shared = await page.evaluate("window.__lastShare || null")
  check(Boolean(shared) && shared.filename === 'data.zip' && shared.url.includes('/api/sessions/sess-file-ui/file?path=') && String(shared.token).length > 20, 'native share bridge receives the authenticated file URL, filename and device token')
  await page.click('#fileViewerCloseBtn')
  await page.waitFor("document.querySelector('#fileViewer').hidden", { timeout: 5000 })

  check(await page.evaluate("document.activeElement && document.activeElement.classList.contains('file-chip')"), 'closing the viewer returns focus to its file card')
  console.log('JS exceptions:', JSON.stringify(page.errors))
  console.log('console errors:', JSON.stringify(page.consoleErrors))
  if (page.errors.length || page.consoleErrors.length) throw new Error('browser errors during file access flow')
  console.log('\nFILE ACCESS FLOW PASSED')
} catch (error) {
  failure = error
  console.error('FILE ACCESS FLOW FAILED:', error.stack || error)
  try { console.error('page text:', (await page.text('#app')).slice(0, 1600)) } catch {}
  try { console.error('JS exceptions:', JSON.stringify(page?.errors)) } catch {}
  try { console.error('console errors:', JSON.stringify(page?.consoleErrors)) } catch {}
} finally {
  try { if (page) await closeEdge(page) } catch {}
  try { fs.rmSync(profile, { recursive: true, force: true }) } catch {}
  try { await bridge?.close() } catch {}
  try { fs.rmSync(tmp, { recursive: true, force: true }) } catch {}
}
if (failure) process.exit(1)
