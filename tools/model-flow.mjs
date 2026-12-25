// End-to-end phone flow for session model and reasoning-effort switching
// against an isolated Bridge plus fake DSH model/session services.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Bridge } from '../plugin/src/bridge.js'
import { launchEdge, closeEdge, sleep } from './cdp.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const screenshots = path.join(root, 'screenshots')
const profile = path.join(root, '.edge-profile-model')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-pocket-model-ui-'))
const sessionId = 'sess-model-ui'
let currentSelection = { provider: 'deepseek-account', model: 'deepseek-chat', reasoningEffort: 'medium' }
const selectCalls = []
const catalog = {
  default: { provider: 'deepseek-account', model: 'deepseek-chat', reasoningEffort: 'medium' },
  routableProviders: ['deepseek-account', 'deepseek'],
  groups: [
    {
      id: 'deepseek-account',
      name: 'DeepSeek 账号',
      models: [
        {
          id: 'deepseek-chat',
          name: 'DeepSeek V3.2',
          description: '日常对话与代码',
          reasoning: {
            efforts: [
              { id: 'low', name: '低', description: '更快，适合简单问题' },
              { id: 'medium', name: '中', description: '速度与质量均衡' },
              { id: 'high', name: '高', description: '更深入的思考' },
            ],
            defaultEffort: 'medium',
          },
        },
        {
          id: 'deepseek-reasoner',
          name: 'DeepSeek Reasoner',
          description: '更深入的推理',
          reasoning: {
            efforts: [
              { id: 'high', name: '高', description: '更深入的思考' },
              { id: 'max', name: '最高', description: '更充分的思考' },
            ],
            defaultEffort: 'high',
          },
        },
      ],
    },
    {
      id: 'deepseek',
      name: 'DeepSeek API',
      models: [{ id: 'deepseek-chat', name: 'DeepSeek Chat API', description: '使用 API Key 的模型' }],
    },
  ],
  failures: [],
}
const modelController = {
  async catalog() { return catalog },
}
const permissionPresets = {
  catalog() { return { options: [{ value: 'read-only', name: 'read-only' }, { value: 'workspace-write', name: 'workspace-write' }, { value: 'danger-full-access', name: 'danger-full-access' }] } },
  async setPreset() { return { currentValue: 'workspace-write' } },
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
        projections: {
          values: {
            title: '模型与推理测试',
            modelSelection: { lastUsed: currentSelection, next: currentSelection },
            permissions: { currentValue: 'workspace-write' },
          },
        },
      }],
    }
  },
  async state() { return { running: false, active: true, pendingInput: [], queue: [], cursor: 0 } },
  async events() { return { records: [], hasMore: false, cursor: 0 } },
  async selectModel(request) {
    selectCalls.push(request)
    const selected = { provider: request.provider, model: request.model }
    if (request.reasoningEffort !== undefined) selected.reasoningEffort = request.reasoningEffort
    currentSelection = selected
    return { selected: { ...selected } }
  },
}
const port = 48897
const adminPort = 48898
const base = `http://127.0.0.1:${port}`
const adminBase = `http://127.0.0.1:${adminPort}`
let bridge
let page
let failure = null

function check(condition, label) {
  if (!condition) throw new Error(`check failed: ${label}`)
  console.log(`ok  ${label}`)
}
async function waitToastGone() {
  await page.waitFor("!document.getElementById('toast').classList.contains('is-visible')", { timeout: 8000 })
  await sleep(350)
}

try {
  bridge = new Bridge({
    controller: fakeController,
    modelController,
    permissionPresets,
    config: { port, adminPort, stateDir: path.join(tmp, 'state'), serverName: 'Model UI PC', host: '127.0.0.1' },
    rootDir: path.join(root, 'plugin'),
    version: '1.2.3-test',
    dshVersion: '0.3.0-test',
  })
  await bridge.start()
  const pair = await (await fetch(adminBase + '/api/admin/pair-code', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DSHP-Admin': '1' }, body: '{}' })).json()
  page = await launchEdge({ port: 9392, profile })
  await page.setupMobile()
  await page.navigate(`${base}/m/#pair=${encodeURIComponent(pair.code)}`, 300)
  await page.waitFor("document.querySelector('.session-card') !== null", { timeout: 20000 })
  await page.waitFor("!document.querySelector('#toast').classList.contains('is-visible')", { timeout: 7000 })
  await page.evaluate("document.querySelector('.session-card').click()")
  await page.waitFor("!document.querySelector('#chatView').hidden", { timeout: 10000 })
  await page.waitFor("!document.getElementById('composerModelRow').hidden && document.getElementById('modelChipText').textContent === 'DeepSeek V3.2'", { timeout: 15000 })
  await page.waitFor("!document.getElementById('effortChip').hidden && document.getElementById('effortChipText').textContent === '推理 · 中'", { timeout: 10000 })

  const controls = await page.evaluate("(() => { const r = (id) => { const x = document.getElementById(id).getBoundingClientRect(); return { w: Math.round(x.width), h: Math.round(x.height), top: Math.round(x.top) } }; return { model: r('modelChip'), effort: r('effortChip'), modelLabel: document.getElementById('modelChip').getAttribute('aria-label'), effortLabel: document.getElementById('effortChip').getAttribute('aria-label'), modelText: document.getElementById('modelChipText').textContent, effortText: document.getElementById('effortChipText').textContent } })()")
  console.log('composer model controls:', JSON.stringify(controls))
  check(controls.model.w >= 44 && controls.model.h >= 44 && controls.effort.w >= 44 && controls.effort.h >= 44, 'model and reasoning chips meet 44×44 touch targets')
  check(controls.modelLabel.includes('DeepSeek V3.2') && controls.effortLabel.includes('中') && Math.abs(controls.model.top - controls.effort.top) <= 2, 'chips show the current model and default reasoning name on one row with accessible labels')
  await waitToastGone()
  await page.screenshot(path.join(screenshots, '24-composer-model-row.png'))
  console.log('screenshot 24-composer-model-row.png')

  await page.click('#modelChip')
  await page.waitFor("!document.getElementById('modelSheet').hidden", { timeout: 5000 })
  await page.waitFor("document.querySelectorAll('#modelOptions .model-option').length === 3", { timeout: 12000 })
  const picker = await page.evaluate("(() => { const options = [...document.querySelectorAll('#modelOptions .model-option')]; return { names: options.map((el) => el.querySelector('strong').textContent), groups: [...document.querySelectorAll('#modelOptions .model-group-name')].map((el) => el.textContent), active: options.find((el) => el.getAttribute('aria-checked') === 'true')?.dataset.modelId || '', minHeight: Math.min(...options.map((el) => Math.round(el.getBoundingClientRect().height))), closeLabel: document.getElementById('modelSheetCloseBtn').getAttribute('aria-label'), text: document.getElementById('modelOptions').innerText } })()")
  console.log('model picker:', JSON.stringify(picker.groups), JSON.stringify(picker.names))
  check(picker.names.join('|') === 'DeepSeek V3.2|DeepSeek Reasoner|DeepSeek Chat API' && picker.groups.join('|') === 'DeepSeek 账号|DeepSeek API', 'model sheet lists provider groups and models from DSH catalog')
  check(picker.active === 'deepseek-chat' && picker.minHeight >= 44 && picker.closeLabel, 'current model is marked and picker rows/close button are touch accessible')
  check(picker.text.includes('日常对话与代码') && picker.text.includes('更深入的推理'), 'model descriptions returned by DSH are shown')
  await sleep(200)
  await page.screenshot(path.join(screenshots, '25-model-picker.png'))
  console.log('screenshot 25-model-picker.png')

  await page.click('[data-model-provider="deepseek-account"][data-model-id="deepseek-reasoner"]')
  await page.waitFor("document.getElementById('modelSheet').hidden", { timeout: 10000 })
  await page.waitFor("document.getElementById('modelChipText').textContent === 'DeepSeek Reasoner'", { timeout: 10000 })
  await page.waitFor("document.getElementById('effortChipText').textContent === '推理 · 高'", { timeout: 10000 })
  const modelCall = selectCalls.at(-1)
  check(modelCall?.provider === 'deepseek-account' && modelCall?.model === 'deepseek-reasoner' && !('reasoningEffort' in modelCall), 'choosing a model posts provider/model only, letting DSH apply that model default effort')
  check(await page.evaluate("document.getElementById('toast').textContent.includes('DeepSeek Reasoner')"), 'a confirmation toast names the newly selected model')
  await waitToastGone()

  await page.click('#effortChip')
  await page.waitFor("!document.getElementById('effortSheet').hidden", { timeout: 5000 })
  await page.waitFor("document.querySelectorAll('#effortOptions .effort-option').length === 2", { timeout: 10000 })
  const effort = await page.evaluate("(() => { const options = [...document.querySelectorAll('#effortOptions .effort-option')]; return { names: options.map((el) => el.querySelector('strong').textContent), active: options.find((el) => el.getAttribute('aria-checked') === 'true')?.dataset.effortId || '', minHeight: Math.min(...options.map((el) => Math.round(el.getBoundingClientRect().height))), subtitle: document.getElementById('effortSheetSubtitle').textContent, text: document.getElementById('effortOptions').innerText } })()")
  console.log('reasoning picker:', JSON.stringify(effort.names), effort.active)
  check(effort.names.join('|') === '高|最高' && effort.active === 'high', 'reasoning sheet lists only efforts published for the newly selected model and marks its default')
  check(effort.subtitle.includes('DeepSeek Reasoner') && effort.minHeight >= 44 && effort.text.includes('更深入的思考'), 'reasoning sheet names the current model and shows effort descriptions')
  await sleep(200)
  await page.screenshot(path.join(screenshots, '26-reasoning-picker.png'))
  console.log('screenshot 26-reasoning-picker.png')

  await page.click('[data-effort-id="max"]')
  await page.waitFor("document.getElementById('effortSheet').hidden", { timeout: 10000 })
  await page.waitFor("document.getElementById('effortChipText').textContent === '推理 · 最高'", { timeout: 10000 })
  const effortCall = selectCalls.at(-1)
  check(effortCall?.provider === 'deepseek-account' && effortCall?.model === 'deepseek-reasoner' && effortCall?.reasoningEffort === 'max', 'choosing an effort posts the same model route with the exact effort id')
  await waitToastGone()

  await page.click('#chatRefreshBtn')
  await page.waitFor("document.getElementById('modelChipText').textContent === 'DeepSeek Reasoner' && document.getElementById('effortChipText').textContent === '推理 · 最高'", { timeout: 10000 })
  check(true, 'refreshing the session keeps the selected model and reasoning effort')

  console.log('JS exceptions:', JSON.stringify(page.errors))
  console.log('console errors:', JSON.stringify(page.consoleErrors))
  if (page.errors.length || page.consoleErrors.length) throw new Error('browser errors during model flow')
  console.log('\nMODEL FLOW PASSED')
} catch (error) {
  failure = error
  console.error('MODEL FLOW FAILED:', error.stack || error)
  try { console.error('page text:', (await page.text('#app')).slice(0, 2500)) } catch {}
  try { console.error('JS exceptions:', JSON.stringify(page?.errors)) } catch {}
  try { console.error('console errors:', JSON.stringify(page?.consoleErrors)) } catch {}
} finally {
  try { if (page) await closeEdge(page) } catch {}
  try { fs.rmSync(profile, { recursive: true, force: true }) } catch {}
  try { await bridge?.close() } catch {}
  try { fs.rmSync(tmp, { recursive: true, force: true }) } catch {}
}
if (failure) process.exit(1)
