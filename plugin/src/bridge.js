import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { DeviceStore } from './state.js'
import { MAX_FILE_BYTES, fileKind, mimeTypeForFile, scanFileReferences } from './files.js'
import {
  activityFrom,
  normalizeRecords,
  progressFrom,
  summaryView,
} from './normalize.js'
import {
  API_VERSION,
  APP_ID,
  clampString,
  errorCode,
  errorText,
  formatPairCode,
  generatePairCode,
  isPlainObject,
  newId,
  normalizePairCode,
  randomToken,
  readJsonBody,
  safeEqual,
} from './util.js'

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
}

const DEFAULT_CONFIG = {
  host: '0.0.0.0',
  port: 47821,
  portRetries: 12,
  adminPort: 47822,
  adminPortRetries: 12,
  publicUrl: '',
  serverName: '',
  pairTtlMs: 10 * 60 * 1000,
  readTimeoutMs: 30_000,
  writeTimeoutMs: 20_000,
  stateDir: '',
}

const LOOPBACK_NAMES = new Set(['127.0.0.1', 'localhost', '::1'])
const MAX_MESSAGE_CHARS = 100_000
const FILE_GRANT_TTL_MS = 24 * 60 * 60 * 1000
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024
const MAX_IMAGE_UPLOAD_BYTES = 50 * 1024 * 1024
const MAX_ATTACHMENTS_PER_MESSAGE = 20
const IMAGE_UPLOAD_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']
const PHONE_REQUEST_PREFIX = 'dshpocket-'

function uploadName(value) {
  let name = typeof value === 'string' ? value : ''
  name = name.replace(/[\u0000-\u001f\u007f]/g, '').replace(/[\\/]+/g, '_').trim()
  if (name.length > 200) {
    const ext = path.extname(name).slice(0, 24)
    name = name.slice(0, 200 - ext.length) + ext
  }
  return name || '附件'
}

async function* limitedUploadChunks(req, maxBytes) {
  let total = 0
  for await (const chunk of req) {
    total += chunk.length
    if (total > maxBytes) {
      const error = new Error('file_too_large')
      error.code = 'file_too_large'
      error.status = 413
      throw error
    }
    yield chunk
  }
}

function cleanQuotaWallets(value) {
  if (!Array.isArray(value)) return []
  return value
    .filter((wallet) => wallet && typeof wallet === 'object' && typeof wallet.currency === 'string' && typeof wallet.balance === 'string')
    .slice(0, 12)
    .map((wallet) => ({ currency: wallet.currency.slice(0, 8), balance: wallet.balance.slice(0, 80) }))
}

function cleanHttpUrl(value) {
  if (typeof value !== 'string' || !value || value.length > 2048) return ''
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : ''
  } catch {
    return ''
  }
}

function cleanModelSelection(value) {
  if (!value || typeof value !== 'object' || typeof value.provider !== 'string' || !value.provider || typeof value.model !== 'string' || !value.model) return null
  const selection = { provider: value.provider.slice(0, 200), model: value.model.slice(0, 300) }
  if (typeof value.reasoningEffort === 'string' && value.reasoningEffort) selection.reasoningEffort = value.reasoningEffort.slice(0, 120)
  return selection
}

function publicModelCatalog(raw) {
  if (!raw || typeof raw !== 'object') return { default: null, groups: [], failures: [] }
  const text = (value, max) => typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : ''
  const groups = []
  for (const group of Array.isArray(raw.groups) ? raw.groups : []) {
    if (!group || typeof group.id !== 'string' || !group.id) continue
    const models = []
    for (const model of Array.isArray(group.models) ? group.models : []) {
      if (!model || typeof model.id !== 'string' || !model.id) continue
      const item = { id: model.id.slice(0, 300), name: text(model.name, 240) || model.id.slice(0, 240) }
      const description = text(model.description, 500)
      if (description) item.description = description
      const reasoning = model.reasoning
      if (reasoning && typeof reasoning === 'object' && Array.isArray(reasoning.efforts)) {
        const efforts = []
        for (const effort of reasoning.efforts) {
          if (!effort || typeof effort.id !== 'string' || !effort.id) continue
          const entry = { id: effort.id.slice(0, 120), name: text(effort.name, 120) || effort.id.slice(0, 120) }
          const effortDescription = text(effort.description, 360)
          if (effortDescription) entry.description = effortDescription
          efforts.push(entry)
          if (efforts.length >= 24) break
        }
        if (efforts.length) {
          item.reasoning = { efforts }
          if (typeof reasoning.defaultEffort === 'string' && efforts.some((effort) => effort.id === reasoning.defaultEffort)) {
            item.reasoning.defaultEffort = reasoning.defaultEffort.slice(0, 120)
          }
        }
      }
      models.push(item)
      if (models.length >= 200) break
    }
    if (models.length) groups.push({ id: group.id.slice(0, 160), name: text(group.name, 160) || group.id.slice(0, 160), models })
    if (groups.length >= 30) break
  }
  const failures = []
  for (const failure of Array.isArray(raw.failures) ? raw.failures : []) {
    if (!failure || typeof failure.id !== 'string' || !failure.id) continue
    failures.push({ id: failure.id.slice(0, 160), name: text(failure.name, 160) || failure.id.slice(0, 160), message: text(failure.message, 300) })
    if (failures.length >= 20) break
  }
  return { default: cleanModelSelection(raw.default), groups, failures }
}

function publicUserQuestions(list) {
  if (!Array.isArray(list) || !list.length || list.length > 20) return null
  if (list.some((question) => question && typeof question === 'object' && question.intent)) return null
  const ids = new Set()
  const result = []
  for (const question of list) {
    if (!question || typeof question !== 'object') return null
    const id = typeof question.id === 'string' ? question.id.trim().slice(0, 120) : ''
    const text = typeof question.question === 'string' ? question.question.trim().slice(0, 4000) : ''
    if (!id || !text || ids.has(id)) return null
    ids.add(id)
    const item = { id, question: text }
    if (typeof question.header === 'string' && question.header.trim()) item.header = question.header.trim().slice(0, 160)
    if (typeof question.detail === 'string' && question.detail.trim()) item.detail = question.detail.trim().slice(0, 8000)
    const options = []
    const labels = new Set()
    for (const option of Array.isArray(question.options) ? question.options : []) {
      if (!option || typeof option.label !== 'string' || !option.label.trim()) continue
      const label = option.label.slice(0, 400)
      if (labels.has(label)) continue
      labels.add(label)
      const entry = { label }
      if (typeof option.description === 'string' && option.description.trim()) entry.description = option.description.trim().slice(0, 1000)
      options.push(entry)
      if (options.length >= 30) break
    }
    if (options.length) item.options = options
    if (question.multiSelect === true) item.multiSelect = true
    result.push(item)
  }
  return result.length ? result : null
}

function validateQuestionAnswers(questions, rawAnswers) {
  if (!Array.isArray(rawAnswers) || rawAnswers.length !== questions.length) {
    return { ok: false, message: '请为每个问题提交一条回答' }
  }
  const byId = new Map()
  for (const raw of rawAnswers) {
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || byId.has(raw.id)) {
      return { ok: false, message: '回答批次格式不正确' }
    }
    byId.set(raw.id, raw)
  }
  const answers = []
  for (const question of questions) {
    const raw = byId.get(question.id)
    if (!raw) return { ok: false, message: '回答批次缺少问题' }
    if (raw.selected !== undefined && !Array.isArray(raw.selected)) return { ok: false, message: '选项格式不正确' }
    if (raw.custom !== undefined && typeof raw.custom !== 'string') return { ok: false, message: '自定义回答格式不正确' }
    const allowed = new Set((question.options || []).map((option) => option.label))
    const selected = []
    for (const label of raw.selected || []) {
      if (typeof label !== 'string' || !allowed.has(label)) return { ok: false, message: '回答中包含不存在的选项' }
      if (!selected.includes(label)) selected.push(label)
    }
    if (question.multiSelect !== true && selected.length > 1) return { ok: false, message: '单选题只能选择一个选项' }
    const custom = typeof raw.custom === 'string' ? raw.custom.trim().slice(0, 2000) : ''
    const ordered = question.multiSelect === true
      ? (question.options || []).filter((option) => selected.includes(option.label)).map((option) => option.label)
      : selected.slice(0, 1)
    const answer = { id: question.id, selected: ordered }
    if (custom) {
      if (question.multiSelect === true) answer.custom = custom
      else {
        answer.selected = []
        answer.custom = custom
      }
    }
    answers.push(answer)
  }
  return { ok: true, answer: { answers } }
}

function rollupSubagentCounts(raw, archived = new Set()) {
  const byId = new Map()
  const parentOf = new Map()
  for (const summary of raw || []) {
    if (!summary || typeof summary !== 'object') continue
    const id = String(summary.sessionId || '')
    if (!id) continue
    byId.set(id, summary)
    if (summary.parentSessionId) parentOf.set(id, String(summary.parentSessionId))
  }
  const counts = new Map()
  for (const summary of byId.values()) {
    if (summary.origin !== 'subagent' || !summary.parentSessionId) continue
    if (archived.has(String(summary.sessionId))) continue
    let parent = parentOf.get(String(summary.sessionId)) || String(summary.parentSessionId)
    const seen = new Set()
    while (parent && !seen.has(parent)) {
      seen.add(parent)
      const count = counts.get(parent) || { total: 0, running: 0 }
      count.total += 1
      if (summary.running) count.running += 1
      counts.set(parent, count)
      parent = parentOf.get(parent) || ''
    }
  }
  return counts
}

function nowIso() {
  return new Date().toISOString()
}

function parsePositiveInt(value, fallback, min, max) {
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) return fallback
  return Math.floor(parsed)
}

function normalizeAddress(address) {
  let value = String(address || '')
  if (value.startsWith('::ffff:')) value = value.slice(7)
  return value
}

function isLoopbackAddress(address) {
  const value = normalizeAddress(address)
  return value === '::1' || value === '127.0.0.1' || value.startsWith('127.')
}

function isLoopbackHost(hostHeader) {
  let value = String(hostHeader || '').trim().toLowerCase()
  if (!value) return false
  if (value.startsWith('[')) {
    const end = value.indexOf(']')
    if (end > 0) value = value.slice(1, end)
  } else {
    value = value.replace(/:\d+$/, '')
  }
  return LOOPBACK_NAMES.has(value) || value.startsWith('127.')
}

function normalizePublicBase(value) {
  const raw = String(value ?? '').trim()
  if (!raw || raw.length > 4096) return ''
  try {
    const url = new URL(raw)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return ''
    if (url.username || url.password) return ''
    const pathname = url.pathname.replace(/\/+$/, '')
    return url.origin + (pathname === '/' ? '' : pathname)
  } catch {
    return ''
  }
}

function privateAddressRank(address) {
  if (/^192\.168\./.test(address)) return 0
  if (/^10\./.test(address)) return 1
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(address)) return 2
  if (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(address)) return 4
  if (/^169\.254\./.test(address)) return 8
  return 5
}

function interfaceRank(name) {
  if (/docker|veth|br-|vmware|virtualbox|vbox|hyper-v|vethernet|wsl|loopback|utun|tun\d|tap\d/i.test(name)) return 5
  if (/wi-?fi|wlan|wireless|ethernet|以太网|无线|en\d|eth\d|wlp/i.test(name)) return -1
  return 0
}

function parsePairUrl(value) {
  if (typeof value !== 'string' || value.length > 4096) return null
  try {
    const url = new URL(value)
    return url
  } catch {
    return null
  }
}

function sendJson(res, status, body, extraHeaders = {}) {
  if (res.headersSent || res.writableEnded) return
  const payload = Buffer.from(JSON.stringify(body))
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': payload.length,
    'Cache-Control': 'no-store',
    ...extraHeaders,
  })
  res.end(payload)
}

function sendText(res, status, body, contentType = 'text/plain; charset=utf-8') {
  if (res.headersSent || res.writableEnded) return
  const payload = Buffer.from(String(body))
  res.writeHead(status, {
    'Content-Type': contentType,
    'Content-Length': payload.length,
    'Cache-Control': 'no-store',
  })
  res.end(payload)
}

function sendFile(req, res, filePath) {
  if (res.headersSent || res.writableEnded) return
  let stat
  try {
    stat = fs.statSync(filePath)
  } catch {
    sendJson(res, 404, { error: 'not_found', message: '资源不存在' })
    return
  }
  if (!stat.isFile()) {
    sendJson(res, 404, { error: 'not_found', message: '资源不存在' })
    return
  }
  const ext = path.extname(filePath).toLowerCase()
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': 'no-store',
  })
  if (req.method === 'HEAD') {
    res.end()
    return
  }
  fs.createReadStream(filePath).on('error', () => res.destroy()).pipe(res)
}

export class Bridge {
  constructor(options = {}) {
    this.ctx = options.ctx || null
    this.controller = options.controller || this.ctx?.sessionController
    if (!this.controller) throw new Error('dsh-pocket-bridge: sessionController is unavailable')
    this.fileUploads = options.fileUploads || (typeof this.ctx?.get === 'function' ? this.ctx.get('fileUploads') : null) || this.ctx?.fileUploads || null
    this.attachments = options.attachments || (typeof this.ctx?.get === 'function' ? this.ctx.get('attachments') : null) || this.ctx?.attachments || null
    this.permissionPresets = options.permissionPresets || (typeof this.ctx?.get === 'function' ? this.ctx.get('permissionPresets') : null) || this.ctx?.permissionPresets || null
    this.deepseekAccount = options.deepseekAccount || (typeof this.ctx?.get === 'function' ? this.ctx.get('deepseekAccount') : null) || this.ctx?.deepseekAccount || null
    this.modelController = options.modelController || (typeof this.ctx?.get === 'function' ? this.ctx.get('modelController') : null) || this.ctx?.modelController || null
    this.workspaceRegistry = options.workspaceRegistry || (typeof this.ctx?.get === 'function' ? this.ctx.get('workspaceRegistry') : null) || this.ctx?.workspaceRegistry || null
    this.subagents = options.subagents || null
    this.maxUploadBytes = Number.isFinite(options.maxUploadBytes) && options.maxUploadBytes > 0 ? options.maxUploadBytes : MAX_UPLOAD_BYTES
    this.maxImageUploadBytes = Number.isFinite(options.maxImageUploadBytes) && options.maxImageUploadBytes > 0 ? options.maxImageUploadBytes : MAX_IMAGE_UPLOAD_BYTES

    const config = options.config && typeof options.config === 'object' ? options.config : {}
    this.config = {
      ...DEFAULT_CONFIG,
      ...config,
      host: typeof config.host === 'string' && config.host.trim() ? config.host.trim() : DEFAULT_CONFIG.host,
      port: Number.isInteger(config.port) && config.port >= 0 && config.port <= 65535 ? config.port : DEFAULT_CONFIG.port,
      portRetries: Number.isInteger(config.portRetries) && config.portRetries >= 0 ? Math.min(config.portRetries, 50) : DEFAULT_CONFIG.portRetries,
      adminPort: Number.isInteger(config.adminPort) && config.adminPort >= 0 && config.adminPort <= 65535 ? config.adminPort : DEFAULT_CONFIG.adminPort,
      adminPortRetries: Number.isInteger(config.adminPortRetries) && config.adminPortRetries >= 0 ? Math.min(config.adminPortRetries, 50) : DEFAULT_CONFIG.adminPortRetries,
      publicUrl: typeof config.publicUrl === 'string' ? config.publicUrl.trim() : '',
      pairTtlMs: Number.isFinite(config.pairTtlMs) && config.pairTtlMs >= 30_000 ? Math.min(config.pairTtlMs, 60 * 60 * 1000) : DEFAULT_CONFIG.pairTtlMs,
      readTimeoutMs: Number.isFinite(config.readTimeoutMs) && config.readTimeoutMs >= 1000 ? config.readTimeoutMs : DEFAULT_CONFIG.readTimeoutMs,
      writeTimeoutMs: Number.isFinite(config.writeTimeoutMs) && config.writeTimeoutMs >= 1000 ? config.writeTimeoutMs : DEFAULT_CONFIG.writeTimeoutMs,
    }

    this.packageDir = options.rootDir || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
    this.publicDir = path.join(this.packageDir, 'public')
    this.version = options.version || '1.2.12'
    this.dshVersion = options.dshVersion || 'unknown'
    this.startedAt = Date.now()
    this.server = null
    this.adminServer = null
    this.port = null
    this.adminPort = null
    // The pairing/admin listener is deliberately loopback-only and cannot be
    // rebound by config. FRP/port forwarding must only target the public port.
    this.adminHost = '127.0.0.1'
    this.closed = false
    this.sseClients = new Set()
    this.fileGrants = new Map()
    this.attachmentGrants = new Map()
    this.approvals = new Map()
    this.questions = new Map()
    this.turnOrigins = new Map()
    this.attachmentSecret = crypto.randomBytes(32)
    this.heartbeat = null
    this.changeTimer = null
    this.pendingChanges = new Set()
    this.activePair = null
    this.pairRate = new Map()
    this.previewQueue = []
    this.previewQueued = new Set()
    this.previewWorker = null

    const dshHome = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
    this.stateDir = this.config.stateDir || path.join(dshHome, 'dsh-pocket')
    fs.mkdirSync(this.stateDir, { recursive: true })
    this.store = new DeviceStore(path.join(this.stateDir, 'state.json'))
    // Previews are a disposable list hint. Rebuild them with the current
    // normalizer after activation so an older cache cannot leak system notices
    // or stale assistant text into the phone list.
    this.store.clearPreviews()
    this.serverName = clampString(this.config.serverName, 64) || os.hostname() || 'DSH Host'
  }

  log(message) {
    console.log(`[dsh-pocket] ${message}`)
  }

  warn(message) {
    console.warn(`[dsh-pocket] ${message}`)
  }

  serverInfo() {
    return {
      name: this.serverName,
      hostname: os.hostname(),
      platform: process.platform,
      bridgeVersion: this.version,
      dshVersion: this.dshVersion,
      apiVersion: API_VERSION,
      port: this.port,
      publicUrl: this.resolvePublicUrl(),
    }
  }

  resolvePublicUrl() {
    const candidates = [this.config.publicUrl, process.env.DSH_POCKET_PUBLIC_URL]
    try {
      const file = path.join(this.stateDir, 'public-url.txt')
      if (fs.existsSync(file)) candidates.push(fs.readFileSync(file, 'utf8'))
    } catch {}
    for (const candidate of candidates) {
      const base = normalizePublicBase(candidate)
      if (base) return base
    }
    return ''
  }

  remoteEntry() {
    const publicUrl = this.resolvePublicUrl()
    if (!publicUrl) return null
    const secure = publicUrl.startsWith('https://')
    return {
      address: 'public',
      name: '公网',
      url: publicUrl,
      label: `公网 · ${publicUrl.replace(/^https?:\/\//, '')}`,
      public: true,
      secure,
      insecure: !secure,
    }
  }

  adminPairUrl() {
    return `http://127.0.0.1:${this.adminPort}/pair`
  }

  clientUrlEntries(lan = this.listNetworkUrls().lan) {
    const entries = []
    const remote = this.remoteEntry()
    if (remote) entries.push(remote)
    for (const item of lan) {
      if (!entries.some((existing) => existing.url === item.url)) entries.push(item)
    }
    return entries
  }

  listNetworkUrls() {
    const lan = []
    const seen = new Set()
    const interfaces = os.networkInterfaces()
    for (const [name, addresses] of Object.entries(interfaces)) {
      for (const address of addresses || []) {
        const family = typeof address.family === 'string' ? address.family : address.family === 4 ? 'IPv4' : 'IPv6'
        if (family !== 'IPv4' || address.internal) continue
        if (seen.has(address.address)) continue
        if (/^169\.254\./.test(address.address)) continue
        seen.add(address.address)
        lan.push({
          address: address.address,
          name,
          url: `http://${address.address}:${this.port}`,
          label: `${name} · ${address.address}`,
          rank: privateAddressRank(address.address) + interfaceRank(name),
        })
      }
    }
    lan.sort((a, b) => a.rank - b.rank || a.address.localeCompare(b.address))
    const clean = lan.map(({ rank: _rank, ...item }) => item)
    const loopback = {
      address: '127.0.0.1',
      name: 'loopback',
      url: `http://127.0.0.1:${this.port}`,
      label: '仅当前电脑',
      loopback: true,
    }
    return { lan: clean, loopback }
  }

  writeRuntime() {
    try {
      const { lan, loopback } = this.listNetworkUrls()
      const runtime = {
        pid: process.pid,
        port: this.port,
        adminPort: this.adminPort,
        host: this.config.host,
        adminHost: this.adminHost,
        pairUrl: this.adminPairUrl(),
        adminPairUrl: this.adminPairUrl(),
        publicUrl: this.resolvePublicUrl(),
        urls: lan,
        startedAt: this.startedAt,
        updatedAt: Date.now(),
        version: this.version,
      }
      fs.writeFileSync(path.join(this.stateDir, 'runtime.json'), `${JSON.stringify(runtime, null, 2)}\n`, 'utf8')
    } catch (error) {
      this.warn(`could not write runtime info: ${errorText(error)}`)
    }
  }

  async start() {
    if (this.server) return this
    this.server = http.createServer((req, res) => {
      this.handlePublicRequest(req, res).catch((error) => this.handleUnhandled(res, error))
    })
    this.adminServer = http.createServer((req, res) => {
      this.handleAdminRequest(req, res).catch((error) => this.handleUnhandled(res, error))
    })
    this.configureHttpServer(this.server)
    this.configureHttpServer(this.adminServer)
    this.port = await this.listenWithRetry(this.server, this.config.host, this.config.port, this.config.portRetries)
    try {
      this.adminPort = await this.listenWithRetry(this.adminServer, this.adminHost, this.config.adminPort, this.config.adminPortRetries)
    } catch (error) {
      await new Promise((resolve) => {
        this.server.close(() => resolve())
        this.server.closeAllConnections?.()
      })
      this.server = null
      this.adminServer = null
      throw error
    }
    this.writeRuntime()
    this.heartbeat = setInterval(() => {
      for (const client of this.sseClients) this.writeSse(client, 'ping', { at: Date.now() })
    }, 20_000)
    this.heartbeat.unref?.()
    this.log(`public bridge ready on ${this.config.host}:${this.port}`)
    this.log(`loopback admin ready on ${this.adminHost}:${this.adminPort}`)
    this.log(`pairing page: ${this.adminPairUrl()}`)
    const publicUrl = this.resolvePublicUrl()
    if (publicUrl) this.log(`remote public URL: ${publicUrl}${publicUrl.startsWith('https://') ? '' : ' (WARNING: not HTTPS)'}`)
    return this
  }

  configureHttpServer(server) {
    server.keepAliveTimeout = 65_000
    server.headersTimeout = 70_000
    server.requestTimeout = 0
    server.on('clientError', (error, socket) => {
      if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\n\r\n')
    })
  }

  listenWithRetry(server, host, firstPort, retries) {
    return new Promise((resolve, reject) => {
      let offset = 0
      const attempt = () => {
        const port = firstPort === 0 ? 0 : firstPort + offset
        if (port > 65535) {
          reject(new Error(`no free port at ${host}:${firstPort}`))
          return
        }
        const onError = (error) => {
          server.off('listening', onListening)
          if (error && error.code === 'EADDRINUSE' && firstPort !== 0 && offset < retries) {
            offset += 1
            setImmediate(attempt)
            return
          }
          reject(error)
        }
        const onListening = () => {
          server.off('error', onError)
          const address = server.address()
          resolve(typeof address === 'object' && address ? address.port : port)
        }
        server.once('error', onError)
        server.once('listening', onListening)
        server.listen(port, host)
      }
      attempt()
    })
  }

  async close() {
    if (this.closed) return
    this.closed = true
    if (this.heartbeat) clearInterval(this.heartbeat)
    if (this.changeTimer) clearTimeout(this.changeTimer)
    for (const approval of [...this.approvals.values()]) {
      try { approval.resolvePhone?.('unavailable') } catch {}
    }
    this.approvals.clear()
    for (const question of [...this.questions.values()]) {
      try { question.rejectPhone?.(new Error('DSH Pocket bridge closed')) } catch {}
    }
    this.questions.clear()
    for (const client of this.sseClients) {
      try {
        client.res.end()
      } catch {}
    }
    this.sseClients.clear()
    const closeServer = (server) => new Promise((resolve) => {
      if (!server) {
        resolve()
        return
      }
      server.close(() => resolve())
      server.closeAllConnections?.()
      setTimeout(resolve, 1000).unref?.()
    })
    await Promise.all([closeServer(this.server), closeServer(this.adminServer)])
    this.server = null
    this.adminServer = null
  }

  handleUnhandled(res, error) {
    this.warn(`request failed: ${errorText(error)}`)
    if (res.headersSent) {
      try {
        res.end()
      } catch {}
    } else {
      sendJson(res, 500, { error: 'internal_error', message: '桥接服务处理请求时出现了问题' })
    }
  }

  setCommonHeaders(res) {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Frame-Options', 'DENY')
  }

  applyCors(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-DSHP-Admin')
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    res.setHeader('Access-Control-Max-Age', '600')
  }

  isAdminAllowed(req) {
    return isLoopbackAddress(req.socket?.remoteAddress) && isLoopbackHost(req.headers?.host)
  }

  sendHealth(res) {
    sendJson(res, 200, {
      ok: true,
      app: APP_ID,
      apiVersion: API_VERSION,
      version: this.version,
      serverName: this.serverName,
      dshVersion: this.dshVersion,
      remoteAccess: Boolean(this.resolvePublicUrl()),
      authRequired: true,
    })
  }

  decodePath(url, res) {
    try {
      return decodeURIComponent(url.pathname)
    } catch {
      sendJson(res, 400, { error: 'bad_path', message: '请求地址格式不正确' })
      return null
    }
  }

  async handlePublicRequest(req, res) {
    this.setCommonHeaders(res)
    const method = (req.method || 'GET').toUpperCase()
    const url = new URL(req.url || '/', 'http://localhost')
    const pathname = this.decodePath(url, res)
    if (pathname === null) return

    const corsPath = pathname === '/api/health' || pathname.startsWith('/api/') || pathname === '/m' || pathname.startsWith('/m/')
    if (corsPath) this.applyCors(req, res)

    if (method === 'OPTIONS') {
      if (corsPath) {
        res.writeHead(204)
        res.end()
      } else {
        sendJson(res, 404, { error: 'not_found', message: '未找到该地址' })
      }
      return
    }

    if (pathname === '/') {
      if (method !== 'GET' && method !== 'HEAD') return sendJson(res, 405, { error: 'method_not_allowed' })
      res.writeHead(302, { Location: `m/${url.search || ''}`, 'Cache-Control': 'no-store' })
      res.end()
      return
    }

    if (pathname === '/favicon.ico') {
      res.writeHead(204, { 'Cache-Control': 'no-store' })
      res.end()
      return
    }

    // The public listener (including FRP-forwarded traffic) must never expose
    // the pairing admin surface. This rejection happens before any Host or
    // loopback-socket heuristics, so spoofing Host: 127.0.0.1 cannot bypass it.
    if (pathname === '/pair' || pathname.startsWith('/pair/') || pathname.startsWith('/api/admin')) {
      sendJson(res, 404, { error: 'not_found', message: '未找到该地址' })
      return
    }

    if (pathname === '/api/health') {
      if (method !== 'GET' && method !== 'HEAD') return sendJson(res, 405, { error: 'method_not_allowed' })
      this.sendHealth(res)
      return
    }

    if (pathname === '/api/pair') {
      if (method !== 'POST') return sendJson(res, 405, { error: 'method_not_allowed', message: '只支持 POST' })
      await this.handlePair(req, res)
      return
    }

    if (pathname.startsWith('/api/')) {
      const signedImageMatch = /^\/api\/sessions\/([^/]+)\/attachments\/image$/.exec(pathname)
      if (signedImageMatch && (method === 'GET' || method === 'HEAD')) {
        const signedSessionId = this.sessionIdFromPath(signedImageMatch[1])
        if (signedSessionId && this.verifyAttachmentSignature(url, signedSessionId)) {
          await this.handleAttachmentRead(req, res, url, signedSessionId, 'image', method)
          return
        }
      }
      const device = this.authenticate(req)
      if (!device) {
        sendJson(res, 401, { error: 'unauthorized', message: '设备尚未配对，或配对凭证已经失效' })
        return
      }
      await this.handleApi(req, res, url, pathname, method, device)
      return
    }

    if (pathname === '/m' || pathname.startsWith('/m/')) {
      if (method !== 'GET' && method !== 'HEAD') return sendJson(res, 405, { error: 'method_not_allowed' })
      await this.handleAppStatic(req, res, pathname)
      return
    }

    sendJson(res, 404, { error: 'not_found', message: '未找到该地址' })
  }

  async handleAdminRequest(req, res) {
    this.setCommonHeaders(res)
    const method = (req.method || 'GET').toUpperCase()
    const url = new URL(req.url || '/', 'http://localhost')
    const pathname = this.decodePath(url, res)
    if (pathname === null) return

    if (!this.isAdminAllowed(req)) {
      if (method === 'GET' && (pathname === '/pair' || pathname === '/pair/')) {
        sendText(res, 403, '配对管理页面只能在这台电脑上通过 http://127.0.0.1 打开。手机上请使用 DSH Pocket。', 'text/plain; charset=utf-8')
      } else {
        sendJson(res, 403, { error: 'forbidden', message: '配对管理只能在这台电脑上访问' })
      }
      return
    }

    if (method === 'OPTIONS') {
      sendJson(res, 403, { error: 'forbidden', message: '不允许跨域访问配对管理接口' })
      return
    }

    if (pathname === '/') {
      if (method !== 'GET' && method !== 'HEAD') return sendJson(res, 405, { error: 'method_not_allowed' })
      res.writeHead(302, { Location: '/pair', 'Cache-Control': 'no-store' })
      res.end()
      return
    }

    if (pathname === '/api/health') {
      if (method !== 'GET' && method !== 'HEAD') return sendJson(res, 405, { error: 'method_not_allowed' })
      this.sendHealth(res)
      return
    }

    await this.handleAdmin(req, res, url, pathname, method)
  }

  async handleAdmin(req, res, url, pathname, method) {
    if (pathname === '/favicon.ico') {
      res.writeHead(204, { 'Cache-Control': 'no-store' })
      res.end()
      return
    }
    if (!this.isAdminAllowed(req)) {
      if (method === 'GET' && (pathname === '/pair' || pathname === '/pair/')) {
        sendText(res, 403, '配对管理页面只能在这台电脑上通过 http://127.0.0.1 打开。手机上请使用 DSH Pocket。', 'text/plain; charset=utf-8')
      } else {
        sendJson(res, 403, { error: 'forbidden', message: '配对管理只能在这台电脑上访问' })
      }
      return
    }

    if (pathname === '/pair' || pathname === '/pair/') {
      if (method !== 'GET' && method !== 'HEAD') return sendJson(res, 405, { error: 'method_not_allowed' })
      res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'")
      sendFile(req, res, path.join(this.publicDir, 'pair.html'))
      return
    }

    if (pathname === '/pair/assets/qrcode.js' && (method === 'GET' || method === 'HEAD')) {
      sendFile(req, res, path.join(this.publicDir, 'vendor', 'qrcode.js'))
      return
    }

    if (pathname.startsWith('/pair/assets/') && (method === 'GET' || method === 'HEAD')) {
      const rel = pathname.slice('/pair/assets/'.length)
      if (rel.includes('/') || rel.includes('\\') || rel.startsWith('.')) return sendJson(res, 404, { error: 'not_found' })
      sendFile(req, res, path.join(this.publicDir, rel))
      return
    }

    if (method === 'GET' && pathname === '/api/admin/info') {
      const { lan } = this.listNetworkUrls()
      sendJson(res, 200, {
        server: this.serverInfo(),
        urls: this.clientUrlEntries(lan),
        loopbackUrl: this.adminPairUrl(),
        stateDir: this.stateDir,
      })
      return
    }

    if (method === 'GET' && pathname === '/api/admin/devices') {
      const connected = new Set([...this.sseClients].map((client) => client.deviceId))
      const devices = this.store.list().map((device) => ({
        id: device.id,
        name: device.name,
        createdAt: device.createdAt,
        lastSeenAt: device.lastSeenAt,
        connected: connected.has(device.id),
      }))
      sendJson(res, 200, { devices })
      return
    }

    if (method === 'POST' && (pathname === '/api/admin/pair-code' || pathname === '/api/admin/revoke')) {
      if (req.headers['x-dshp-admin'] !== '1') {
        sendJson(res, 403, { error: 'forbidden', message: '缺少管理请求标识' })
        return
      }
      let body
      try {
        body = await readJsonBody(req, 16 * 1024)
      } catch (error) {
        sendJson(res, error.status || 400, { error: error.code || 'bad_request', message: errorText(error) })
        return
      }

      if (pathname === '/api/admin/pair-code') {
        this.ensurePairCode(Boolean(body.force))
        const { lan } = this.listNetworkUrls()
        sendJson(res, 200, this.pairPayload(lan))
        return
      }

      if (pathname === '/api/admin/revoke') {
        const id = typeof body.deviceId === 'string' ? body.deviceId : ''
        const ok = this.store.revoke(id)
        if (ok) {
          for (const client of [...this.sseClients]) {
            if (client.deviceId === id) {
              this.sseClients.delete(client)
              try {
                client.res.end()
              } catch {}
            }
          }
        }
        sendJson(res, ok ? 200 : 404, ok ? { ok: true } : { error: 'not_found', message: '设备不存在' })
        return
      }
    }

    sendJson(res, 404, { error: 'not_found', message: '未找到该管理接口' })
  }

  ensurePairCode(force = false) {
    const now = Date.now()
    if (!force && this.activePair && !this.activePair.usedAt && this.activePair.expiresAt > now + 5000) {
      return this.activePair
    }
    this.activePair = {
      code: generatePairCode(),
      createdAt: now,
      expiresAt: now + this.config.pairTtlMs,
      usedAt: null,
    }
    return this.activePair
  }

  pairPayload(lan = this.listNetworkUrls().lan) {
    const pair = this.activePair
    const code = pair ? formatPairCode(pair.code) : ''
    const entries = this.clientUrlEntries(lan)
    const remote = entries.find((item) => item.public) || null
    const urls = entries.map((item) => {
      const encodedCode = encodeURIComponent(code)
      return {
        ...item,
        appLink: `dshpocket://pair?url=${encodeURIComponent(item.url)}&code=${encodedCode}`,
        webLink: `${item.url}/m/#pair=${encodedCode}`,
      }
    })
    return {
      server: this.serverInfo(),
      code,
      expiresAt: pair?.expiresAt || 0,
      ttlMs: this.config.pairTtlMs,
      urls,
      loopbackUrl: this.adminPairUrl(),
      qrValue: urls[0]?.appLink || '',
      webQrValue: urls[0]?.webLink || '',
      selectedUrl: urls[0]?.url || '',
      hasLan: lan.length > 0,
      hasNetwork: urls.length > 0,
      publicUrl: remote?.url || '',
      publicInsecure: Boolean(remote && remote.insecure),
    }
  }

  authenticate(req) {
    const header = req.headers.authorization
    if (typeof header !== 'string') return null
    const match = /^Bearer\s+(.+)$/i.exec(header.trim())
    if (!match) return null
    return this.store.authenticate(match[1].trim()) || null
  }

  pairRateFor(req) {
    const key = normalizeAddress(req.socket?.remoteAddress) || 'unknown'
    const now = Date.now()
    let entry = this.pairRate.get(key)
    if (!entry || entry.resetAt <= now) {
      entry = { failures: 0, resetAt: now + 60_000 }
      this.pairRate.set(key, entry)
    }
    return entry
  }

  async handlePair(req, res) {
    const rate = this.pairRateFor(req)
    if (rate.failures >= 8) {
      sendJson(res, 429, { error: 'too_many_attempts', message: '配对尝试过于频繁，请稍后再试' })
      return
    }
    let body
    try {
      body = await readJsonBody(req, 16 * 1024)
    } catch (error) {
      sendJson(res, error.status || 400, { error: error.code || 'bad_request', message: errorText(error) })
      return
    }
    const candidate = normalizePairCode(body.code)
    const now = Date.now()
    if (this.activePair && this.activePair.expiresAt <= now) this.activePair = null
    const pair = this.activePair
    const valid = Boolean(pair && !pair.usedAt && pair.expiresAt > now && safeEqual(candidate, pair.code))
    if (!valid) {
      rate.failures += 1
      sendJson(res, 401, { error: 'pair_code_invalid', message: '配对码不正确或已经在电脑上过期' })
      return
    }
    const name = clampString(String(body.deviceName || '').replace(/[\u0000-\u001f]/g, ''), 48) || '我的手机'
    const created = this.store.add(name)
    pair.usedAt = now
    const { lan } = this.listNetworkUrls()
    this.log(`paired new device "${created.device.name}" (${created.device.id}); active devices: ${this.store.list().length}`)
    sendJson(res, 200, {
      token: created.token,
      device: { id: created.device.id, name: created.device.name, createdAt: created.device.createdAt },
      server: this.serverInfo(),
      apiVersion: API_VERSION,
      urls: this.clientUrlEntries(lan).map(({ address, name: interfaceName, url, public: isPublic }) => ({ address, name: interfaceName, url, public: Boolean(isPublic) })),
    })
  }

  async handleAppStatic(req, res, pathname) {
    if (pathname === '/m') {
      res.writeHead(302, { Location: `m/${new URL(req.url || '/', 'http://localhost').search}`, 'Cache-Control': 'no-store' })
      res.end()
      return
    }
    let rel = pathname.slice('/m/'.length)
    if (!rel) rel = 'index.html'
    if (rel.startsWith('pair') || rel.startsWith('vendor/') || rel.includes('..') || rel.includes('\\')) {
      sendJson(res, 404, { error: 'not_found', message: '资源不存在' })
      return
    }
    const base = path.resolve(this.publicDir)
    const file = path.resolve(base, rel)
    if (file !== base && !file.startsWith(`${base}${path.sep}`)) {
      sendJson(res, 404, { error: 'not_found', message: '资源不存在' })
      return
    }
    if (rel === 'index.html') {
      res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; worker-src 'self'; manifest-src 'self'; base-uri 'none'; frame-ancestors 'none'")
    }
    sendFile(req, res, file)
  }

  signalFor(timeoutMs) {
    return AbortSignal.timeout(timeoutMs)
  }

  errorStatus(error) {
    const code = errorCode(error) || ''
    if (code === 'session/not-found' || code === 'session/migration-required') return 404
    if (code === 'gateway/bad-request' || code === 'session/title-invalid' || code === 'session/attachment-invalid') return 400
    if (code === 'session/agent-busy' || code === 'session/writer-held' || code === 'session/conflict' || code === 'session/steer-unavailable') return 409
    if (code === 'gateway/cancelled' || error?.name === 'TimeoutError' || error?.name === 'AbortError') return 504
    return 500
  }

  respondControllerError(res, error, fallback) {
    const status = this.errorStatus(error)
    if (status >= 500) this.warn(`${fallback}: ${errorText(error)}`)
    sendJson(res, status, {
      error: errorCode(error) || 'dsh_error',
      message: status === 500 ? fallback : errorText(error),
    })
  }

  sessionIdFromPath(raw) {
    if (typeof raw !== 'string' || raw.length < 1 || raw.length > 180) return null
    if (!/^[A-Za-z0-9_.:-]+$/.test(raw)) return null
    return raw
  }

  async listRawSessions(signal) {
    const result = await this.controller.list({}, signal)
    const items = Array.isArray(result?.items) ? result.items : Array.isArray(result) ? result : []
    return items
  }

  archivedSessionIdSet() {
    const archived = new Set()
    try {
      const ids = this.workspaceRegistry && this.workspaceRegistry.archivedSessionIds
      if (ids && typeof ids[Symbol.iterator] === 'function') {
        for (const id of ids) archived.add(String(id))
      }
    } catch {}
    return archived
  }

  subagentService() {
    if (this.subagents) return this.subagents
    try {
      return (typeof this.ctx?.get === 'function' ? this.ctx.get('subagents') : null) || this.ctx?.subagents || null
    } catch {
      return null
    }
  }

  async collectSubagents(rootSessionId, signal, summaries) {
    const service = this.subagentService()
    if (!service || typeof service.listDescendants !== 'function') return { total: 0, running: 0, subagents: [] }
    let descendants
    try {
      descendants = await service.listDescendants(rootSessionId, signal)
    } catch {
      return { total: 0, running: 0, subagents: [] }
    }
    if (!Array.isArray(descendants)) return { total: 0, running: 0, subagents: [] }
    const summaryById = new Map((summaries || []).map((summary) => [String(summary.sessionId), summary]))
    const now = Date.now()
    const rows = []
    for (const entry of descendants) {
      if (!entry || entry.kind !== 'child' || entry.mode === 'external') continue
      const id = entry.id === undefined || entry.id === null ? '' : String(entry.id)
      if (!id) continue
      const summary = summaryById.get(id)
      const updatedAt = Number(summary?.updatedAt) || 0
      const running = Boolean(summary?.running)
      if (!running && updatedAt < now - 24 * 60 * 60 * 1000) continue
      rows.push({ entry, summary, running, updatedAt })
    }
    rows.sort((a, b) => (Number(b.running) - Number(a.running)) || (b.updatedAt - a.updatedAt))
    const selected = rows.slice(0, 12)
    const subagents = await Promise.all(selected.map(async (row) => {
      const entry = row.entry
      const id = String(entry.id)
      const parentId = typeof entry.parentId === 'string' ? entry.parentId : ''
      const mode = entry.mode === 'continuable' || entry.mode === 'one-shot' || entry.mode === 'unknown' ? entry.mode : 'unknown'
      const result = {
        id,
        parentId,
        depth: Number(entry.depth) || 1,
        name: typeof entry.name === 'string' && entry.name ? entry.name : null,
        label: typeof entry.label === 'string' && entry.label ? entry.label : null,
        path: typeof entry.path === 'string' && entry.path ? entry.path : null,
        mode,
        running: row.running,
        hasChildren: Boolean(entry.hasChildren),
        updatedAt: row.updatedAt || null,
        activity: null,
        progress: null,
        preview: '',
      }
      try {
        const page = await this.controller.events({
          address: { kind: 'subagent', parentSessionId: parentId, childSessionId: id, mode },
          maxMessages: 60,
          turnWindow: { minMessages: 20, minTurns: 1 },
        }, signal)
        const normalized = normalizeRecords(page?.records || [])
        const fakeState = { running: row.running }
        result.progress = progressFrom(fakeState, normalized)
        result.activity = activityFrom(fakeState, normalized)
        if (normalized.preview) result.preview = normalized.preview
        else if (row.summary?.preview && row.summary.preview !== '打开查看对话') result.preview = String(row.summary.preview).slice(0, 500)
      } catch {
        if (row.summary?.preview && row.summary.preview !== '打开查看对话') result.preview = String(row.summary.preview).slice(0, 500)
      }
      return result
    }))
    return { total: rows.length, running: rows.filter((row) => row.running).length, subagents }
  }

  async handleApi(req, res, url, pathname, method, device) {
    if (pathname === '/api/me') {
      if (method !== 'GET') return sendJson(res, 405, { error: 'method_not_allowed' })
      sendJson(res, 200, {
        device: { id: device.id, name: device.name, createdAt: device.createdAt },
        server: this.serverInfo(),
        features: { send: true, cancel: true, createSession: true, liveUpdates: true, olderMessages: true, files: true, uploads: true, attachments: true, permissions: true, approvals: true, questions: true, quota: true, models: true },
        generatedAt: Date.now(),
      })
      return
    }

    if (pathname === '/api/sessions') {
      if (method === 'GET') {
        try {
          const raw = await this.listRawSessions(this.signalFor(this.config.readTimeoutMs))
          const includeAll = url.searchParams.get('all') === '1'
          const archived = this.archivedSessionIdSet()
          const visible = raw.filter((summary) => !archived.has(String(summary.sessionId)) && (includeAll || (!summary.blank && summary.origin !== 'subagent')))
          const subagentCounts = rollupSubagentCounts(raw, archived)
          const sessions = visible
            .map((summary) => {
              const view = summaryView(summary, this.store.getPreview(String(summary.sessionId)))
              const count = subagentCounts.get(view.id)
              if (count && count.total) {
                view.subagentsRunning = count.running
                view.subagentsTotal = count.total
              }
              return view
            })
            .sort((a, b) => b.updatedAt - a.updatedAt)
            .slice(0, 400)
          this.queuePreviewPrefetch(visible)
          sendJson(res, 200, { sessions, total: visible.length, generatedAt: Date.now() })
        } catch (error) {
          if (errorCode(error) === 'gateway/cancelled' || error?.name === 'TimeoutError' || error?.name === 'AbortError') {
            sendJson(res, 504, { error: 'timeout', message: '读取会话列表超时，请稍后重试' })
          } else {
            this.respondControllerError(res, error, '读取会话列表失败，请确认 DSH 仍在运行')
          }
        }
        return
      }
      if (method === 'POST') {
        let body
        try {
          body = await readJsonBody(req, 16 * 1024)
        } catch (error) {
          sendJson(res, error.status || 400, { error: error.code || 'bad_request', message: errorText(error) })
          return
        }
        const request = {}
        if (typeof body.cwd === 'string' && body.cwd.trim()) request.cwd = body.cwd.trim()
        if (typeof body.agentPreset === 'string' && body.agentPreset.trim()) request.agentPreset = body.agentPreset.trim()
        try {
          const created = await this.controller.create(request)
          const sessionId = String(created?.sessionId || '')
          if (!sessionId) throw new Error('DSH did not return a Session identity')
          sendJson(res, 200, { sessionId, agentPreset: created?.agentPreset || null })
        } catch (error) {
          this.respondControllerError(res, error, '新建会话失败')
        }
        return
      }
      return sendJson(res, 405, { error: 'method_not_allowed' })
    }

    if (pathname === '/api/permissions') {
      if (method !== 'GET') return sendJson(res, 405, { error: 'method_not_allowed' })
      await this.handlePermissionsRead(req, res, url)
      return
    }

    if (pathname === '/api/approvals') {
      if (method !== 'GET') return sendJson(res, 405, { error: 'method_not_allowed' })
      sendJson(res, 200, { approvals: this.publicApprovals(), generatedAt: Date.now() })
      return
    }

    if (pathname === '/api/account/quota') {
      if (method !== 'GET') return sendJson(res, 405, { error: 'method_not_allowed' })
      await this.handleQuotaRead(req, res)
      return
    }

    if (pathname === '/api/models') {
      if (method !== 'GET') return sendJson(res, 405, { error: 'method_not_allowed' })
      await this.handleModelsRead(req, res)
      return
    }

    const approvalDecisionMatch = /^\/api\/approvals\/([^/]+)\/decision$/.exec(pathname)
    if (approvalDecisionMatch) {
      if (method !== 'POST') return sendJson(res, 405, { error: 'method_not_allowed' })
      await this.handleApprovalDecision(req, res, approvalDecisionMatch[1])
      return
    }

    if (pathname === '/api/questions') {
      if (method !== 'GET') return sendJson(res, 405, { error: 'method_not_allowed' })
      sendJson(res, 200, { questions: this.publicQuestions(), generatedAt: Date.now() })
      return
    }

    const questionAnswerMatch = /^\/api\/questions\/([^/]+)\/answer$/.exec(pathname)
    if (questionAnswerMatch) {
      if (method !== 'POST') return sendJson(res, 405, { error: 'method_not_allowed' })
      await this.handleQuestionAnswer(req, res, questionAnswerMatch[1])
      return
    }

    const eventsMatch = /^\/api\/sessions\/([^/]+)\/events$/.exec(pathname)
    const detailMatch = /^\/api\/sessions\/([^/]+)$/.exec(pathname)
    const fileMatch = /^\/api\/sessions\/([^/]+)\/file$/.exec(pathname)
    const messagesMatch = /^\/api\/sessions\/([^/]+)\/messages$/.exec(pathname)
    const cancelMatch = /^\/api\/sessions\/([^/]+)\/cancel$/.exec(pathname)
    const uploadsMatch = /^\/api\/sessions\/([^/]+)\/uploads$/.exec(pathname)
    const attachmentMatch = /^\/api\/sessions\/([^/]+)\/attachments\/(image|file)$/.exec(pathname)
    const permissionMatch = /^\/api\/sessions\/([^/]+)\/permission$/.exec(pathname)
    const modelMatch = /^\/api\/sessions\/([^/]+)\/model$/.exec(pathname)

    if (detailMatch || eventsMatch) {
      if (method !== 'GET') return sendJson(res, 405, { error: 'method_not_allowed' })
      const sessionId = this.sessionIdFromPath((detailMatch || eventsMatch)[1])
      if (!sessionId) return sendJson(res, 400, { error: 'bad_session_id', message: '会话标识不正确' })
      await this.handleSessionRead(req, res, url, sessionId)
      return
    }

    if (messagesMatch) {
      if (method !== 'POST') return sendJson(res, 405, { error: 'method_not_allowed' })
      const sessionId = this.sessionIdFromPath(messagesMatch[1])
      if (!sessionId) return sendJson(res, 400, { error: 'bad_session_id', message: '会话标识不正确' })
      await this.handleMessageSend(req, res, sessionId)
      return
    }

    if (uploadsMatch) {
      if (method !== 'POST') return sendJson(res, 405, { error: 'method_not_allowed' })
      const sessionId = this.sessionIdFromPath(uploadsMatch[1])
      if (!sessionId) return sendJson(res, 400, { error: 'bad_session_id', message: '会话标识不正确' })
      await this.handleAttachmentUpload(req, res, url, sessionId)
      return
    }

    if (attachmentMatch) {
      if (method !== 'GET' && method !== 'HEAD') return sendJson(res, 405, { error: 'method_not_allowed' })
      const sessionId = this.sessionIdFromPath(attachmentMatch[1])
      if (!sessionId) return sendJson(res, 400, { error: 'bad_session_id', message: '会话标识不正确' })
      await this.handleAttachmentRead(req, res, url, sessionId, attachmentMatch[2], method)
      return
    }

    if (permissionMatch) {
      if (method !== 'POST') return sendJson(res, 405, { error: 'method_not_allowed' })
      const sessionId = this.sessionIdFromPath(permissionMatch[1])
      if (!sessionId) return sendJson(res, 400, { error: 'bad_session_id', message: '会话标识不正确' })
      await this.handlePermissionSet(req, res, sessionId)
      return
    }

    if (modelMatch) {
      if (method !== 'POST') return sendJson(res, 405, { error: 'method_not_allowed' })
      const sessionId = this.sessionIdFromPath(modelMatch[1])
      if (!sessionId) return sendJson(res, 400, { error: 'bad_session_id', message: '会话标识不正确' })
      await this.handleModelSet(req, res, sessionId)
      return
    }

    if (fileMatch) {
      if (method !== 'GET' && method !== 'HEAD') return sendJson(res, 405, { error: 'method_not_allowed' })
      const sessionId = this.sessionIdFromPath(fileMatch[1])
      if (!sessionId) return sendJson(res, 400, { error: 'bad_session_id', message: '会话标识不正确' })
      this.handleFileRead(req, res, url, sessionId, method)
      return
    }

    if (cancelMatch) {
      if (method !== 'POST') return sendJson(res, 405, { error: 'method_not_allowed' })
      const sessionId = this.sessionIdFromPath(cancelMatch[1])
      if (!sessionId) return sendJson(res, 400, { error: 'bad_session_id', message: '会话标识不正确' })
      try {
        const value = await this.controller.cancel({ sessionId })
        sendJson(res, 200, { accepted: value?.accepted !== false })
      } catch (error) {
        this.respondControllerError(res, error, '停止当前回复失败')
      }
      return
    }

    if (pathname === '/api/events') {
      if (method !== 'GET') return sendJson(res, 405, { error: 'method_not_allowed' })
      this.handleSse(req, res, device)
      return
    }

    sendJson(res, 404, { error: 'not_found', message: '未找到该接口' })
  }

  async handleSessionRead(req, res, url, sessionId) {
    const limit = parsePositiveInt(url.searchParams.get('limit'), 140, 10, 300)
    const beforeRaw = url.searchParams.get('before')
    const before = beforeRaw === null ? null : parsePositiveInt(beforeRaw, -1, 0, Number.MAX_SAFE_INTEGER)
    const signal = this.signalFor(this.config.readTimeoutMs)
    const pageRequest = {
      address: { kind: 'session', sessionId },
      maxMessages: limit,
      turnWindow: { minMessages: Math.min(40, limit), minTurns: 2 },
    }
    if (before !== null && before >= 0) pageRequest.beforeSeq = before

    const [stateResult, pageResult, listResult] = await Promise.allSettled([
      this.controller.state({ sessionId }, signal),
      this.controller.events(pageRequest, signal),
      this.listRawSessions(signal),
    ])

    if (pageResult.status === 'rejected') {
      this.respondControllerError(res, pageResult.reason, '读取会话内容失败')
      return
    }
    const page = pageResult.value || {}
    const normalized = normalizeRecords(page.records || [])
    const state = stateResult.status === 'fulfilled' && stateResult.value
      ? stateResult.value
      : { running: false, active: false, pendingInput: [], queue: [], cursor: null }
    const summaries = listResult.status === 'fulfilled' ? listResult.value : []
    const found = summaries.find((item) => String(item.sessionId) === sessionId)
    const rawSummary = found || {
      sessionId,
      updatedAt: normalized.messages.at(-1)?.time || 0,
      running: Boolean(state.running),
      blank: normalized.messages.length === 0,
      agentAvailable: Boolean(state.running || state.active),
      cwd: '',
      projections: { values: { title: normalized.preview ? normalized.preview.slice(0, 60) : '未命名对话' } },
    }
    const session = summaryView(rawSummary, normalized.preview || this.store.getPreview(sessionId))
    if (normalized.preview) this.store.setPreview(sessionId, normalized.preview)
    // Only files that actually occur in this session's visible transcript are
    // exposed to the phone. The capability is scoped to the session and expires.
    scanFileReferences(normalized.messages, session.cwd || '')
    this.rememberFileGrants(sessionId, normalized.messages)
    this.rememberAttachmentGrants(sessionId, normalized.messages)
    this.decorateAttachments(sessionId, normalized.messages)
    const queue = Array.isArray(state.queue) ? state.queue : []
    const pendingInput = Array.isArray(state.pendingInput) ? state.pendingInput : []
    const subagentInfo = await this.collectSubagents(sessionId, signal, summaries)
    sendJson(res, 200, {
      session,
      state: {
        running: Boolean(state.running),
        active: Boolean(state.active),
        cursor: state.cursor ?? null,
        pendingInput,
        queueCount: queue.length,
      },
      messages: normalized.messages,
      toolCalls: normalized.toolCalls,
      hasMore: Boolean(page.hasMore),
      oldestSeq: normalized.oldestSeq,
      nextBefore: normalized.oldestSeq ?? (Number.isFinite(Number(page.cursor)) ? Number(page.cursor) : null),
      activity: activityFrom(state, normalized),
      progress: progressFrom(state, normalized),
      subagents: subagentInfo.subagents,
      subagentsTotal: subagentInfo.total,
      subagentsRunning: subagentInfo.running,
      generatedAt: Date.now(),
    })
  }

  rememberFileGrants(sessionId, messages) {
    const now = Date.now()
    const grants = this.fileGrants.get(sessionId) || new Map()
    for (const [filePath, expiresAt] of grants) {
      if (expiresAt <= now) grants.delete(filePath)
    }
    for (const message of messages || []) {
      for (const ref of message.fileRefs || []) grants.set(ref.path, now + FILE_GRANT_TTL_MS)
    }
    if (grants.size) this.fileGrants.set(sessionId, grants)
    else this.fileGrants.delete(sessionId)
  }

  rememberAttachmentGrants(sessionId, messages) {
    const now = Date.now()
    const grants = this.attachmentGrants.get(sessionId) || new Map()
    for (const [attachmentId, grant] of grants) {
      if (!grant || !Number.isFinite(grant.expiresAt) || grant.expiresAt <= now) grants.delete(attachmentId)
    }
    for (const message of messages || []) {
      for (const attachment of message.attachments || []) {
        if (!attachment || attachment.type !== 'image' && attachment.type !== 'file') continue
        if (typeof attachment.attachmentId !== 'string' || !attachment.attachmentId || attachment.attachmentId.length > 300) continue
        const existing = grants.get(attachment.attachmentId)
        if (existing && existing.expiresAt > now) continue
        let ref
        if (attachment.type === 'image') {
          ref = {
            attachmentId: attachment.attachmentId,
            mediaType: typeof attachment.mediaType === 'string' ? attachment.mediaType : '',
            bytes: Number(attachment.bytes) || 0,
            width: Number(attachment.width) || 0,
            height: Number(attachment.height) || 0,
          }
          if (typeof attachment.name === 'string' && attachment.name) ref.name = attachment.name
          if (attachment.originalDimensions && typeof attachment.originalDimensions === 'object') {
            ref.originalDimensions = {
              width: Number(attachment.originalDimensions.width) || 0,
              height: Number(attachment.originalDimensions.height) || 0,
            }
          }
        } else {
          ref = {
            attachmentId: attachment.attachmentId,
            name: typeof attachment.name === 'string' && attachment.name ? attachment.name : '附件',
            bytes: Number(attachment.bytes) || 0,
          }
        }
        grants.set(attachment.attachmentId, { type: attachment.type, attachment: ref, expiresAt: now + FILE_GRANT_TTL_MS })
      }
    }
    if (grants.size) this.attachmentGrants.set(sessionId, grants)
    else this.attachmentGrants.delete(sessionId)
  }

  decorateAttachments(sessionId, messages) {
    const grants = this.attachmentGrants.get(sessionId)
    for (const message of messages || []) {
      for (const attachment of message.attachments || []) {
        if (!attachment || typeof attachment !== 'object') continue
        attachment.kind = attachment.type === 'image' ? 'image' : fileKind(attachment.name || '')
        if (attachment.type === 'image') {
          const grant = grants ? grants.get(attachment.attachmentId) : null
          if (grant) attachment.url = this.attachmentImageUrl(sessionId, attachment.attachmentId, grant.expiresAt)
        }
      }
    }
  }

  attachmentImageUrl(sessionId, attachmentId, expiresAt) {
    const signature = crypto.createHmac('sha256', this.attachmentSecret)
      .update(`${sessionId}\n${attachmentId}\n${expiresAt}`)
      .digest('base64url')
    return `/api/sessions/${encodeURIComponent(sessionId)}/attachments/image?attachmentId=${encodeURIComponent(attachmentId)}&expires=${expiresAt}&signature=${encodeURIComponent(signature)}`
  }

  verifyAttachmentSignature(url, sessionId) {
    const attachmentId = url.searchParams.get('attachmentId') || ''
    const rawExpires = url.searchParams.get('expires') || ''
    const expires = Number(rawExpires)
    const given = url.searchParams.get('signature') || ''
    if (!attachmentId || attachmentId.length > 300 || !given || !Number.isSafeInteger(expires)) return false
    const now = Date.now()
    if (expires <= now || expires > now + FILE_GRANT_TTL_MS + 60_000) return false
    const expected = crypto.createHmac('sha256', this.attachmentSecret)
      .update(`${sessionId}\n${attachmentId}\n${expires}`)
      .digest('base64url')
    if (!safeEqual(given, expected)) return false
    const grant = this.attachmentGrants.get(sessionId)?.get(attachmentId)
    return Boolean(grant && grant.type === 'image' && grant.expiresAt === expires && grant.expiresAt > now)
  }

  handleFileRead(req, res, url, sessionId, method) {
    const rawPath = url.searchParams.get('path') || ''
    if (!rawPath || rawPath.length > 4096) {
      sendJson(res, 400, { error: 'bad_file_path', message: '文件路径不正确' })
      return
    }
    let canonical
    try {
      canonical = typeof fs.realpathSync.native === 'function' ? fs.realpathSync.native(rawPath) : fs.realpathSync(rawPath)
    } catch {
      sendJson(res, 404, { error: 'file_not_found', message: '文件不存在或已被移走' })
      return
    }
    const grants = this.fileGrants.get(sessionId)
    const expiresAt = grants ? grants.get(canonical) : 0
    if (!expiresAt || expiresAt <= Date.now()) {
      sendJson(res, 403, { error: 'file_not_authorized', message: '这个文件未被当前会话授权，请刷新会话后再试' })
      return
    }
    let stat
    try {
      stat = fs.statSync(canonical)
    } catch {
      sendJson(res, 404, { error: 'file_not_found', message: '文件不存在或已被移走' })
      return
    }
    if (!stat.isFile()) {
      sendJson(res, 404, { error: 'file_not_found', message: '这不是一个文件' })
      return
    }
    if (stat.size > MAX_FILE_BYTES) {
      sendJson(res, 413, { error: 'file_too_large', message: '文件过大，手机端暂不读取' })
      return
    }
    const filename = encodeURIComponent(path.basename(canonical)).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)
    res.writeHead(200, {
      'Content-Type': mimeTypeForFile(canonical),
      'Content-Length': String(stat.size),
      'Content-Disposition': `inline; filename*=UTF-8''${filename}`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': 'sandbox',
    })
    if (method === 'HEAD') {
      res.end()
      return
    }
    const stream = fs.createReadStream(canonical)
    stream.on('error', () => res.destroy())
    stream.pipe(res)
  }

  async handleAttachmentRead(req, res, url, sessionId, kind, method) {
    const attachmentId = url.searchParams.get('attachmentId') || ''
    if (!attachmentId || attachmentId.length > 300) {
      sendJson(res, 400, { error: 'bad_attachment_id', message: '附件标识不正确' })
      return
    }
    const grant = this.attachmentGrants.get(sessionId)?.get(attachmentId)
    if (!grant || grant.expiresAt <= Date.now()) {
      sendJson(res, 403, { error: 'attachment_not_authorized', message: '这个附件未被当前会话授权，请刷新会话后再试' })
      return
    }
    if (grant.type !== kind) {
      sendJson(res, 404, { error: 'attachment_not_found', message: '附件不存在' })
      return
    }
    const ref = grant.attachment
    const name = (typeof ref.name === 'string' && ref.name) || (kind === 'image' ? '图片' : '附件')
    if (kind === 'image') {
      try {
        let data
        if (this.attachments && typeof this.attachments.readImage === 'function') {
          const stored = await this.attachments.readImage(ref, this.signalFor(this.config.readTimeoutMs))
          data = stored && stored.data
        } else if (typeof this.controller.attachment === 'function') {
          const stored = await this.controller.attachment({ sessionId, attachment: ref })
          data = Buffer.from(String(stored?.data || ''), 'base64')
        } else {
          throw new Error('image attachment service unavailable')
        }
        if (!(data instanceof Uint8Array)) throw new Error('image data unavailable')
        const filename = encodeURIComponent(name).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)
        res.writeHead(200, {
          'Content-Type': typeof ref.mediaType === 'string' && ref.mediaType ? ref.mediaType : mimeTypeForFile(name),
          'Content-Length': String(data.byteLength),
          'Content-Disposition': `inline; filename*=UTF-8''${filename}`,
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': 'sandbox',
        })
        if (method === 'HEAD') res.end()
        else res.end(Buffer.from(data))
      } catch (error) {
        if (res.headersSent) {
          res.destroy()
          return
        }
        if (error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
          sendJson(res, 504, { error: 'timeout', message: '读取附件超时，请稍后重试' })
          return
        }
        this.warn(`attachment image read failed: ${errorText(error)}`)
        sendJson(res, 500, { error: errorCode(error) || 'attachment_read_failed', message: '读取会话附件失败' })
      }
      return
    }
    if (!this.attachments || typeof this.attachments.readFileStream !== 'function') {
      sendJson(res, 503, { error: 'attachments_unavailable', message: '会话附件服务不可用，请重启 DSH 后再试' })
      return
    }
    const bytes = Number(ref.bytes) || 0
    const filename = encodeURIComponent(name).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)
    res.writeHead(200, {
      'Content-Type': mimeTypeForFile(name),
      ...(bytes > 0 ? { 'Content-Length': String(bytes) } : {}),
      'Content-Disposition': `inline; filename*=UTF-8''${filename}`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': 'sandbox',
    })
    if (method === 'HEAD') {
      res.end()
      return
    }
    try {
      let sent = 0
      for await (const chunk of this.attachments.readFileStream(ref, this.signalFor(this.config.readTimeoutMs))) {
        if (res.destroyed) return
        sent += chunk.length
        if (bytes > 0 && sent > bytes) throw new Error('attachment size mismatch')
        if (!res.write(chunk)) await new Promise((resolve) => res.once('drain', resolve))
      }
      res.end()
    } catch (error) {
      this.warn(`attachment file read failed: ${errorText(error)}`)
      res.destroy()
    }
  }

  async handleAttachmentUpload(req, res, url, sessionId) {
    if (!this.fileUploads || typeof this.fileUploads.uploadStream !== 'function') {
      req.resume()
      sendJson(res, 503, { error: 'uploads_unavailable', message: '附件上传服务不可用，请重启 DSH 后再试' })
      return
    }
    const contentType = String(req.headers['content-type'] || '').split(';', 1)[0].trim().toLowerCase()
    if (contentType !== 'application/octet-stream') {
      req.resume()
      sendJson(res, 415, { error: 'unsupported_media_type', message: '附件上传需要 application/octet-stream' })
      return
    }
    const rawKind = url.searchParams.get('kind')
    const kind = rawKind === 'image' ? 'image' : rawKind === 'file' || rawKind === null ? 'file' : 'invalid'
    if (kind === 'invalid') {
      req.resume()
      sendJson(res, 400, { error: 'bad_upload_kind', message: '附件类型不正确' })
      return
    }
    const mediaType = (url.searchParams.get('mediaType') || '').trim().toLowerCase()
    if (kind === 'image' && (!IMAGE_UPLOAD_TYPES.includes(mediaType) || typeof this.fileUploads.uploadImageStream !== 'function')) {
      req.resume()
      sendJson(res, 400, { error: 'unsupported_image_type', message: '图片仅支持 PNG、JPEG、WebP 或 GIF' })
      return
    }
    const limit = kind === 'image' ? this.maxImageUploadBytes : this.maxUploadBytes
    const declared = Number(req.headers['content-length'])
    if (Number.isFinite(declared) && declared > limit) {
      req.resume()
      sendJson(res, 413, { error: 'file_too_large', message: kind === 'image' ? '图片过大，单张最多 50 MB' : '文件过大，单个最多 100 MB' })
      return
    }
    const name = uploadName(url.searchParams.get('name') || '')
    const controller = new AbortController()
    const onAborted = () => controller.abort()
    const onClose = () => { if (!res.writableFinished) controller.abort() }
    req.on('aborted', onAborted)
    res.on('close', onClose)
    try {
      const data = limitedUploadChunks(req, limit)
      if (kind === 'image') {
        const staged = await this.fileUploads.uploadImageStream({ sessionId, data, mediaType, name, signal: controller.signal })
        const image = staged?.image || {}
        if (!staged?.receiptId) throw new Error('upload receipt missing')
        sendJson(res, 200, {
          ok: true,
          receiptId: staged.receiptId,
          upload: {
            type: 'image',
            name: typeof image.name === 'string' && image.name ? image.name : name,
            bytes: Number(image.bytes) || 0,
            mediaType: typeof image.mediaType === 'string' && image.mediaType ? image.mediaType : mediaType,
            width: Number(image.width) || 0,
            height: Number(image.height) || 0,
          },
        })
      } else {
        const staged = await this.fileUploads.uploadStream({ sessionId, data, name, signal: controller.signal })
        const file = staged?.file || {}
        if (!staged?.receiptId) throw new Error('upload receipt missing')
        sendJson(res, 200, {
          ok: true,
          receiptId: staged.receiptId,
          upload: { type: 'file', name: typeof file.name === 'string' && file.name ? file.name : name, bytes: Number(file.bytes) || 0 },
        })
      }
    } catch (error) {
      if (res.writableEnded || res.destroyed) return
      if (error && error.code === 'file_too_large') {
        sendJson(res, 413, { error: 'file_too_large', message: kind === 'image' ? '图片过大，单张最多 50 MB' : '文件过大，单个最多 100 MB' })
        return
      }
      const status = this.errorStatus(error)
      if (status >= 500) this.warn(`attachment upload failed: ${errorText(error)}`)
      sendJson(res, status, { error: errorCode(error) || 'upload_failed', message: status === 500 ? '上传附件失败，请稍后重试' : errorText(error) })
    } finally {
      req.off('aborted', onAborted)
      res.off('close', onClose)
    }
  }

  permissionService() {
    if (this.permissionPresets) return this.permissionPresets
    try {
      return (typeof this.ctx?.get === 'function' ? this.ctx.get('permissionPresets') : null) || this.ctx?.permissionPresets || null
    } catch {
      return null
    }
  }

  publicPermissionCatalog(catalog) {
    if (!catalog || typeof catalog !== 'object' || !Array.isArray(catalog.options)) return null
    const options = []
    for (const raw of catalog.options) {
      if (!raw || typeof raw.value !== 'string' || !raw.value) continue
      const option = { value: raw.value, name: typeof raw.name === 'string' && raw.name ? raw.name : raw.value }
      if (typeof raw.description === 'string' && raw.description) option.description = raw.description
      options.push(option)
    }
    return {
      options,
      defaultPreset: typeof catalog.defaultPreset === 'string' ? catalog.defaultPreset : '',
    }
  }

  async handlePermissionsRead(req, res, url) {
    const service = this.permissionService()
    if (!service || typeof service.catalog !== 'function') {
      sendJson(res, 503, { error: 'permissions_unavailable', message: '权限模式服务不可用，请重启 DSH 后再试' })
      return
    }
    const rawSession = url.searchParams.get('sessionId')
    let sessionId = ''
    if (rawSession) {
      sessionId = this.sessionIdFromPath(rawSession)
      if (!sessionId) {
        sendJson(res, 400, { error: 'bad_session_id', message: '会话标识不正确' })
        return
      }
    }
    let catalog
    try {
      catalog = this.publicPermissionCatalog(await service.catalog())
    } catch (error) {
      this.respondControllerError(res, error, '读取权限模式失败，请稍后重试')
      return
    }
    let currentValue = null
    if (sessionId) {
      try {
        const raw = await this.listRawSessions(this.signalFor(this.config.readTimeoutMs))
        const found = raw.find((item) => String(item.sessionId) === sessionId)
        if (found) currentValue = summaryView(found).permission
      } catch {}
    }
    sendJson(res, 200, { catalog, currentValue, sessionId: sessionId || null })
  }

  async handlePermissionSet(req, res, sessionId) {
    let body
    try {
      body = await readJsonBody(req, 16 * 1024)
    } catch (error) {
      sendJson(res, error.status || 400, { error: error.code || 'bad_request', message: errorText(error) })
      return
    }
    const preset = typeof body.preset === 'string' ? body.preset.trim() : ''
    if (!preset || preset.length > 120 || /[\u0000-\u001f\u007f]/.test(preset)) {
      sendJson(res, 400, { error: 'bad_permission_preset', message: '权限模式名称不正确' })
      return
    }
    if ((preset === 'danger-full-access' || preset === 'auto') && body.acknowledge !== true) {
      sendJson(res, 400, { error: 'full_access_confirmation_required', message: '启用这个权限模式前需要先确认风险。' })
      return
    }
    const service = this.permissionService()
    if (!service || typeof service.setPreset !== 'function') {
      sendJson(res, 503, { error: 'permissions_unavailable', message: '权限模式服务不可用，请重启 DSH 后再试' })
      return
    }
    try {
      const value = await service.setPreset({ sessionId, preset })
      const currentValue = value && typeof value.currentValue === 'string' ? value.currentValue : preset
      this.notifyChanged(sessionId, 'permission')
      sendJson(res, 200, { ok: true, sessionId, currentValue })
    } catch (error) {
      this.respondControllerError(res, error, '切换权限模式失败，请稍后重试')
    }
  }

  publicApprovals(sessionId = '') {
    const list = []
    for (const approval of this.approvals.values()) {
      if (!approval || approval.settled || approval.delegated) continue
      if (sessionId && approval.sessionId !== sessionId) continue
      list.push({
        id: approval.id,
        sessionId: approval.sessionId,
        toolName: approval.toolName,
        callId: approval.callId || null,
        reason: approval.reason || '',
        displayReason: approval.displayReason || null,
        createdAt: approval.createdAt,
      })
    }
    list.sort((a, b) => a.createdAt - b.createdAt)
    return list
  }

  broadcastApprovals() {
    if (this.closed) return
    const payload = { approvals: this.publicApprovals(), at: Date.now() }
    for (const client of [...this.sseClients]) this.writeSse(client, 'approvals', payload)
  }

  async handleApprovalDecision(req, res, rawId) {
    if (typeof rawId !== 'string' || !/^[A-Za-z0-9_-]{8,100}$/.test(rawId)) {
      sendJson(res, 400, { error: 'bad_approval_id', message: '审批标识不正确' })
      return
    }
    let body
    try {
      body = await readJsonBody(req, 16 * 1024)
    } catch (error) {
      sendJson(res, error.status || 400, { error: error.code || 'bad_request', message: errorText(error) })
      return
    }
    const decision = typeof body.decision === 'string' ? body.decision : ''
    if (decision !== 'allow' && decision !== 'reject') {
      sendJson(res, 400, { error: 'bad_approval_decision', message: '请选择允许或拒绝' })
      return
    }
    const result = this.decideApproval(rawId, decision)
    if (!result) {
      sendJson(res, 404, { error: 'approval_not_pending', message: '这个审批已经结束或已由手机提交' })
      return
    }
    sendJson(res, 200, { ok: true, approval: result })
  }

  decideApproval(id, decision) {
    if (decision !== 'allow' && decision !== 'reject') return null
    const approval = this.approvals.get(id)
    if (!approval || approval.settled || approval.delegated) return null
    const outcome = decision === 'allow' ? 'allowed-once' : 'rejected'
    approval.settled = true
    approval.outcome = outcome
    this.approvals.delete(id)
    try { approval.resolvePhone?.(outcome) } catch {}
    this.broadcastApprovals()
    return { id, sessionId: approval.sessionId, outcome }
  }

  async handleApprovalRequest(request, next) {
    const delegate = typeof next === 'function' ? next : () => Promise.resolve('unavailable')
    if (this.closed || !request || typeof request !== 'object') return delegate()
    const agent = request.agent
    if (!agent || typeof agent !== 'object') return delegate()
    const session = agent.session
    if (session?.header?.origin === 'subagent') return delegate()
    const sessionId = this.sessionIdFromPath(String(agent.id || session?.id || session?.header?.id || ''))
    if (!sessionId) return delegate()
    // Approvals belong to the device that submitted the message of this turn.
    // A local desktop turn must keep showing its approval in DSH itself; a
    // phone-submitted turn keeps its approval pending on the phone, even if the
    // phone reconnects later. There is no timed hand-over between devices.
    if (this.turnOrigins.get(sessionId) !== 'phone') return delegate()
    const signal = request.signal
    if (signal && signal.aborted) return 'cancelled'

    const toolName = typeof request.toolName === 'string' && request.toolName.trim()
      ? request.toolName.trim().slice(0, 120)
      : '工具操作'
    const reason = typeof request.reason === 'string' ? request.reason.trim().slice(0, 2000) : ''
    let displayReason = null
    if (request.displayReason && typeof request.displayReason === 'object') {
      displayReason = {}
      for (const [locale, text] of Object.entries(request.displayReason)) {
        if (!/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(locale) || typeof text !== 'string' || !text.trim()) continue
        displayReason[locale] = text.trim().slice(0, 2000)
      }
      if (!Object.keys(displayReason).length) displayReason = null
    }
    const approval = {
      id: crypto.randomUUID(),
      sessionId,
      toolName,
      callId: typeof request.callId === 'string' ? request.callId.slice(0, 200) : null,
      reason,
      displayReason,
      createdAt: Date.now(),
      settled: false,
      delegated: false,
      resolvePhone: null,
    }
    const phoneOutcome = new Promise((resolve) => { approval.resolvePhone = resolve })
    this.approvals.set(approval.id, approval)
    this.broadcastApprovals()

    const outcomes = new Set(['allowed-once', 'rejected', 'cancelled', 'unavailable'])
    const normalizeOutcome = (value) => outcomes.has(value) ? value : 'unavailable'
    const phoneResult = phoneOutcome.then((outcome) => ({ source: 'phone', outcome: normalizeOutcome(outcome) }))
    let onAbort
    const aborted = new Promise((resolve) => {
      if (!signal) return
      if (signal.aborted) {
        resolve({ source: 'abort' })
        return
      }
      onAbort = () => resolve({ source: 'abort' })
      signal.addEventListener('abort', onAbort, { once: true })
    })
    try {
      const first = await Promise.race([phoneResult, aborted])
      if (first.source === 'phone') return normalizeOutcome(first.outcome)
      return 'cancelled'
    } finally {
      if (onAbort && signal) signal.removeEventListener('abort', onAbort)
      if (this.approvals.get(approval.id) === approval) {
        this.approvals.delete(approval.id)
        this.broadcastApprovals()
      }
    }
  }

  publicQuestions(sessionId = '') {
    const list = []
    for (const entry of this.questions.values()) {
      if (!entry || entry.settled || entry.delegated) continue
      if (sessionId && entry.sessionId !== sessionId) continue
      list.push({ id: entry.id, sessionId: entry.sessionId, questions: entry.questions, createdAt: entry.createdAt })
    }
    list.sort((a, b) => a.createdAt - b.createdAt)
    return list
  }

  broadcastQuestions() {
    if (this.closed) return
    const payload = { questions: this.publicQuestions(), at: Date.now() }
    for (const client of [...this.sseClients]) this.writeSse(client, 'questions', payload)
  }

  decideQuestion(id, rawAnswers) {
    const entry = this.questions.get(id)
    if (!entry || entry.settled || entry.delegated) return null
    const checked = validateQuestionAnswers(entry.questions, rawAnswers)
    if (!checked.ok) return { error: checked.message }
    entry.settled = true
    this.questions.delete(id)
    try { entry.resolvePhone?.(checked.answer) } catch {}
    this.broadcastQuestions()
    return { id: entry.id, sessionId: entry.sessionId, outcome: 'answered' }
  }

  async handleQuestionAnswer(req, res, rawId) {
    if (typeof rawId !== 'string' || !/^[A-Za-z0-9_-]{8,100}$/.test(rawId)) {
      sendJson(res, 400, { error: 'bad_question_id', message: '提问标识不正确' })
      return
    }
    let body
    try {
      body = await readJsonBody(req, 128 * 1024)
    } catch (error) {
      sendJson(res, error.status || 400, { error: error.code || 'bad_request', message: errorText(error) })
      return
    }
    const result = this.decideQuestion(rawId, body && body.answers)
    if (!result) {
      sendJson(res, 404, { error: 'question_not_pending', message: '这个提问已经结束或已由手机提交' })
      return
    }
    if (result.error) {
      sendJson(res, 400, { error: 'bad_question_answer', message: result.error })
      return
    }
    sendJson(res, 200, { ok: true, question: result })
  }

  async handleUserQuestionsRequest(request, next) {
    const delegate = typeof next === 'function' ? next : () => Promise.reject(new Error('no user-questions answerer available'))
    if (this.closed || !request || typeof request !== 'object') return delegate()
    const agent = request.agent
    if (!agent || typeof agent !== 'object' || agent.session?.header?.origin === 'subagent') return delegate()
    const sessionId = this.sessionIdFromPath(String(agent.id || agent.session?.id || ''))
    if (!sessionId) return delegate()
    // Route by the origin of this turn's user message: phone-submitted turns
    // stay on the phone until answered or aborted; local turns keep the
    // original DSH desktop question UI and never enter the phone queue.
    if (this.turnOrigins.get(sessionId) !== 'phone') return delegate()
    const questions = publicUserQuestions(request.questions)
    if (!questions) return delegate()
    const signal = request.signal
    const abortError = () => Object.assign(new Error('user question was aborted'), { code: 'ASK_ABORTED' })
    if (signal && signal.aborted) throw abortError()

    const entry = {
      id: crypto.randomUUID(),
      sessionId,
      questions,
      createdAt: Date.now(),
      settled: false,
      delegated: false,
      resolvePhone: null,
      rejectPhone: null,
    }
    const phoneOutcome = new Promise((resolve, reject) => {
      entry.resolvePhone = resolve
      entry.rejectPhone = reject
    })
    const phoneResult = phoneOutcome.then(
      (answer) => ({ source: 'phone', answer }),
      (error) => ({ source: 'phone-error', error }),
    )
    this.questions.set(entry.id, entry)
    this.broadcastQuestions()

    let onAbort
    const aborted = new Promise((resolve) => {
      if (!signal) return
      if (signal.aborted) {
        resolve({ source: 'abort' })
        return
      }
      onAbort = () => resolve({ source: 'abort' })
      signal.addEventListener('abort', onAbort, { once: true })
    })
    try {
      const first = await Promise.race([phoneResult, aborted])
      if (first.source === 'phone') return first.answer
      if (first.source === 'phone-error') throw first.error
      throw abortError()
    } finally {
      if (onAbort && signal) signal.removeEventListener('abort', onAbort)
      if (this.questions.get(entry.id) === entry) {
        this.questions.delete(entry.id)
        this.broadcastQuestions()
      }
    }
  }

  accountService() {
    if (this.deepseekAccount) return this.deepseekAccount
    try {
      return (typeof this.ctx?.get === 'function' ? this.ctx.get('deepseekAccount') : null) || this.ctx?.deepseekAccount || null
    } catch {
      return null
    }
  }

  modelService() {
    if (this.modelController) return this.modelController
    try {
      return (typeof this.ctx?.get === 'function' ? this.ctx.get('modelController') : null) || this.ctx?.modelController || null
    } catch {
      return null
    }
  }

  async handleModelsRead(req, res) {
    const service = this.modelService()
    if (!service || typeof service.catalog !== 'function') {
      sendJson(res, 503, { error: 'model_catalog_unavailable', message: '模型目录服务不可用，请重启 DSH 后再试' })
      return
    }
    try {
      const catalog = await service.catalog()
      sendJson(res, 200, { catalog: publicModelCatalog(catalog), fetchedAt: Date.now() })
    } catch (error) {
      this.respondControllerError(res, error, '读取可用模型失败')
    }
  }

  async handleModelSet(req, res, sessionId) {
    if (typeof this.controller?.selectModel !== 'function') {
      sendJson(res, 503, { error: 'model_switch_unavailable', message: '当前 DSH 不支持切换模型' })
      return
    }
    let body
    try {
      body = await readJsonBody(req, 16 * 1024)
    } catch (error) {
      sendJson(res, error.status || 400, { error: error.code || 'bad_request', message: errorText(error) })
      return
    }
    const provider = typeof body?.provider === 'string' ? body.provider.trim() : ''
    const model = typeof body?.model === 'string' ? body.model.trim() : ''
    let effort = body?.reasoningEffort === null ? undefined : body?.reasoningEffort
    if (!provider || !model || provider.length > 200 || model.length > 300) {
      sendJson(res, 400, { error: 'bad_model_selection', message: '请选择提供方和模型' })
      return
    }
    if (effort !== undefined && (typeof effort !== 'string' || !effort.trim() || effort.length > 120)) {
      sendJson(res, 400, { error: 'bad_reasoning_effort', message: '推理等级不正确' })
      return
    }
    if (effort !== undefined) effort = effort.trim()
    const service = this.modelService()
    if (!service || typeof service.catalog !== 'function') {
      sendJson(res, 503, { error: 'model_catalog_unavailable', message: '模型目录服务不可用，请重启 DSH 后再试' })
      return
    }
    let catalog
    try {
      catalog = publicModelCatalog(await service.catalog())
    } catch (error) {
      this.respondControllerError(res, error, '读取可用模型失败')
      return
    }
    const group = catalog.groups.find((item) => item.id === provider)
    const info = group && group.models.find((item) => item.id === model)
    if (!info) {
      sendJson(res, 400, { error: 'model_not_available', message: 'DSH 当前没有这个模型，刷新模型列表后再试' })
      return
    }
    if (effort !== undefined && !(info.reasoning && info.reasoning.efforts.some((item) => item.id === effort))) {
      sendJson(res, 400, { error: 'reasoning_effort_unavailable', message: '这个模型不支持所选的推理等级' })
      return
    }
    const request = { sessionId, provider, model }
    if (effort !== undefined) request.reasoningEffort = effort
    try {
      const value = await this.controller.selectModel(request)
      const selected = cleanModelSelection(value && value.selected) || cleanModelSelection(request)
      sendJson(res, 200, { ok: true, sessionId, selected })
      this.notifyChanged(sessionId, 'model')
    } catch (error) {
      this.respondControllerError(res, error, '切换模型失败')
    }
  }

  async handleQuotaRead(req, res) {
    const service = this.accountService()
    if (!service || typeof service.getState !== 'function' || typeof service.getBalance !== 'function') {
      sendJson(res, 503, { error: 'account_unavailable', message: '账号服务不可用，请重启 DSH 后再试' })
      return
    }
    let accountState
    try {
      accountState = await service.getState()
    } catch (error) {
      this.respondControllerError(res, error, '读取账号状态失败，请稍后重试')
      return
    }
    let signedIn = Boolean(accountState && accountState.status === 'credential-stored')
    const usageUrl = cleanHttpUrl(accountState?.links?.usageUrl)
    const topUpUrl = cleanHttpUrl(accountState?.links?.topUpUrl)
    const result = {
      signedIn,
      balanceStatus: signedIn ? 'failed' : 'signed_out',
      purchased: [],
      bonus: [],
      profile: null,
      links: usageUrl || topUpUrl ? { usageUrl, topUpUrl } : null,
      fetchedAt: Date.now(),
    }
    if (!signedIn) {
      sendJson(res, 200, result)
      return
    }
    const client = {
      version: this.dshVersion && this.dshVersion !== 'unknown' ? String(this.dshVersion) : this.version,
      locale: 'zh-CN',
      timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60,
    }
    const [balanceResult, profileResult] = await Promise.allSettled([
      service.getBalance(client),
      typeof service.getProfile === 'function' ? service.getProfile(client) : Promise.resolve(null),
    ])
    if (profileResult.status === 'fulfilled') {
      const profile = profileResult.value
      if (profile && profile.status === 'ready' && profile.value && typeof profile.value === 'object') {
        const safeProfile = {}
        if (typeof profile.value.name === 'string' && profile.value.name.trim()) safeProfile.name = profile.value.name.trim().slice(0, 160)
        if (typeof profile.value.contact === 'string' && profile.value.contact.trim()) safeProfile.contact = profile.value.contact.trim().slice(0, 160)
        if (Object.keys(safeProfile).length) result.profile = safeProfile
      }
    }
    if (balanceResult.status === 'fulfilled' && balanceResult.value === null) {
      result.signedIn = false
      result.balanceStatus = 'signed_out'
      result.profile = null
    } else if (balanceResult.status === 'fulfilled' && balanceResult.value && balanceResult.value.status === 'ready') {
      result.balanceStatus = 'ready'
      result.purchased = cleanQuotaWallets(balanceResult.value.value)
      result.bonus = cleanQuotaWallets(balanceResult.value.bonusWallets)
    } else {
      result.balanceStatus = 'failed'
      try {
        const latest = await service.getState()
        if (!latest || latest.status !== 'credential-stored') {
          result.signedIn = false
          result.balanceStatus = 'signed_out'
          result.profile = null
        }
      } catch {}
    }
    result.fetchedAt = Date.now()
    sendJson(res, 200, result)
  }

  async handleMessageSend(req, res, sessionId) {
    let body
    try {
      body = await readJsonBody(req, 512 * 1024)
    } catch (error) {
      sendJson(res, error.status || 400, { error: error.code || 'bad_request', message: errorText(error) })
      return
    }
    const text = typeof body.text === 'string' ? body.text : ''
    const receipts = []
    if (body.receipts !== undefined) {
      if (!Array.isArray(body.receipts)) {
        sendJson(res, 400, { error: 'bad_receipts', message: '附件凭证格式不正确' })
        return
      }
      for (const rawReceipt of body.receipts) {
        if (typeof rawReceipt !== 'string' || !/^[A-Za-z0-9_-]{8,100}$/.test(rawReceipt)) {
          sendJson(res, 400, { error: 'bad_receipts', message: '附件凭证格式不正确，请重新添加附件' })
          return
        }
        if (!receipts.includes(rawReceipt)) receipts.push(rawReceipt)
      }
      if (receipts.length > MAX_ATTACHMENTS_PER_MESSAGE) {
        sendJson(res, 400, { error: 'too_many_attachments', message: `一条消息最多添加 ${MAX_ATTACHMENTS_PER_MESSAGE} 个附件` })
        return
      }
    }
    if (!text.trim() && !receipts.length) {
      sendJson(res, 400, { error: 'empty_message', message: '消息内容不能为空' })
      return
    }
    if (text.length > MAX_MESSAGE_CHARS) {
      sendJson(res, 400, { error: 'message_too_long', message: `消息过长，请控制在 ${MAX_MESSAGE_CHARS} 个字符以内` })
      return
    }
    const mode = body.mode === 'steer' ? 'steer' : 'queue'
    const rawRequestId = typeof body.requestId === 'string' ? body.requestId.trim() : ''
    const suppliedRequestId = /^[A-Za-z0-9_-]{8,80}$/.test(rawRequestId)
      ? rawRequestId.replace(/^dshpocket-/, '')
      : ''
    // DSH records this request id as source.rpcId on the user/message event.
    // A private prefix lets the bridge associate later approvals/questions
    // with the device that actually submitted this turn's message.
    const requestId = (PHONE_REQUEST_PREFIX + (suppliedRequestId || newId())).slice(0, 80)
    let clientTimeZone = 'Asia/Shanghai'
    if (typeof body.clientTimeZone === 'string' && body.clientTimeZone.length <= 80) {
      try {
        new Intl.DateTimeFormat('en', { timeZone: body.clientTimeZone }).format(new Date())
        clientTimeZone = body.clientTimeZone
      } catch {}
    }
    const content = []
    if (text.trim()) content.push({ type: 'text', text })
    for (const receiptId of receipts) content.push({ type: 'file', receiptId })
    const request = {
      requestId,
      sessionId,
      mode,
      content,
      clientTimeZone,
    }
    try {
      const value = await this.controller.prompt(request, this.signalFor(this.config.writeTimeoutMs))
      if (!value?.accepted) throw new Error('prompt was not accepted')
      sendJson(res, 200, { accepted: true, requestId, mode, sessionId, attachmentCount: receipts.length })
    } catch (error) {
      this.respondControllerError(res, error, '消息发送失败，请稍后重试')
    }
  }

  handleSse(req, res, device) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    })
    res.flushHeaders?.()
    res.socket?.setNoDelay?.(true)
    res.socket?.setTimeout?.(0)
    const client = { res, deviceId: device.id, connectedAt: Date.now() }
    this.sseClients.add(client)
    const cleanup = () => {
      this.sseClients.delete(client)
    }
    req.on('close', cleanup)
    res.on('close', cleanup)
    res.on('error', cleanup)
    this.writeSse(client, 'hello', { at: Date.now(), server: this.serverInfo(), deviceId: device.id })
    this.writeSse(client, 'approvals', { approvals: this.publicApprovals(), at: Date.now() })
    this.writeSse(client, 'questions', { questions: this.publicQuestions(), at: Date.now() })
  }

  observeSessionEvent(sessionId, event) {
    if (!sessionId || !event || typeof event !== 'object') return
    const sid = String(sessionId)
    if (event.type === 'turn/start') {
      this.turnOrigins.set(sid, '')
      return
    }
    if (event.type === 'turn/end') {
      this.turnOrigins.delete(sid)
      return
    }
    if (event.type === 'user/message') {
      const source = event.data && typeof event.data === 'object' ? event.data.source : null
      if (source && (source.kind === 'user' || source.kind === 'retry')) {
        const rpcId = typeof source.rpcId === 'string' ? source.rpcId : ''
        this.turnOrigins.set(sid, rpcId.startsWith(PHONE_REQUEST_PREFIX) ? 'phone' : 'local')
      }
    }
    if (event.type !== 'user/message' && event.type !== 'assistant/message') return
    try {
      const normalized = normalizeRecords([{ type: 'event', event }])
      if (normalized.preview) this.store.setPreview(String(sessionId), normalized.preview)
    } catch {}
  }

  queuePreviewPrefetch(sessions) {
    if (this.closed) return
    let added = 0
    for (const summary of sessions) {
      if (added >= 12 || this.previewQueued.size >= 24) break
      const id = String(summary.sessionId || '')
      if (!id || summary.blank || summary.origin === 'subagent') continue
      if (this.store.getPreview(id) || this.previewQueued.has(id)) continue
      this.previewQueued.add(id)
      this.previewQueue.push({ id, updatedAt: summary.updatedAt })
      added += 1
    }
    if (!this.previewQueue.length) return
    if (!this.previewWorker) {
      this.previewWorker = this.drainPreviewQueue().finally(() => {
        this.previewWorker = null
        this.notifyChanged('*', 'previews')
      })
    }
  }

  async drainPreviewQueue() {
    while (!this.closed && this.previewQueue.length) {
      const job = this.previewQueue.shift()
      try {
        if (!this.store.getPreview(job.id)) {
          const page = await this.controller.events({
            address: { kind: 'session', sessionId: job.id },
            maxMessages: 16,
          }, this.signalFor(this.config.readTimeoutMs))
          const normalized = normalizeRecords(page?.records || [])
          if (normalized.preview) this.store.setPreview(job.id, normalized.preview)
        }
      } catch (error) {
        this.warn(`could not prefetch preview for ${job.id}: ${errorText(error)}`)
      } finally {
        this.previewQueued.delete(job.id)
      }
    }
  }

  writeSse(client, event, data) {
    const res = client?.res
    if (!res || res.writableEnded || res.destroyed) {
      if (client) this.sseClients.delete(client)
      return
    }
    try {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
    } catch {
      this.sseClients.delete(client)
    }
  }

  notifyChanged(sessionId, reason = '') {
    if (this.closed) return
    this.pendingChanges.add(typeof sessionId === 'string' && sessionId ? sessionId : '*')
    if (!this.pendingChanges.has('*')) this.pendingChanges.add('*')
    if (this.changeTimer) return
    this.changeTimer = setTimeout(() => {
      this.changeTimer = null
      const sessions = [...this.pendingChanges].filter((item) => item !== '*')
      this.pendingChanges.clear()
      const data = { at: Date.now(), sessions, reason }
      for (const client of [...this.sseClients]) this.writeSse(client, 'changed', data)
    }, 220)
    this.changeTimer.unref?.()
  }
}

export function createBridge(options) {
  return new Bridge(options)
}
