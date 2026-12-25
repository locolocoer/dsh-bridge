import fs from 'node:fs'
import path from 'node:path'
import { newId, randomToken, safeEqual, sha256 } from './util.js'

const STATE_VERSION = 1

function initialStore() {
  return { version: STATE_VERSION, devices: [], previews: {} }
}

function sanitizeLoadedStore(value) {
  const store = initialStore()
  if (!value || typeof value !== 'object') return store
  if (Array.isArray(value.devices)) {
    for (const raw of value.devices) {
      if (!raw || typeof raw !== 'object') continue
      if (typeof raw.id !== 'string' || typeof raw.tokenHash !== 'string') continue
      store.devices.push({
        id: raw.id,
        name: typeof raw.name === 'string' ? raw.name : '手机',
        tokenHash: raw.tokenHash,
        createdAt: Number(raw.createdAt) || Date.now(),
        lastSeenAt: Number(raw.lastSeenAt) || 0,
      })
    }
  }
  if (value.previews && typeof value.previews === 'object') {
    for (const [id, preview] of Object.entries(value.previews)) {
      if (typeof preview === 'string') store.previews[id] = preview
    }
  }
  return store
}

export class DeviceStore {
  constructor(file) {
    this.file = file
    this.state = initialStore()
    this.lastSaved = 0
    this.load()
  }

  load() {
    try {
      if (!fs.existsSync(this.file)) return
      const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8'))
      this.state = sanitizeLoadedStore(parsed)
    } catch (error) {
      console.warn(`[dsh-pocket] could not read device store: ${error.message}`)
      try {
        if (fs.existsSync(this.file)) fs.copyFileSync(this.file, `${this.file}.broken-${Date.now()}`)
      } catch {}
      this.state = initialStore()
    }
  }

  save(force = false) {
    const now = Date.now()
    if (!force && now - this.lastSaved < 1500) return
    this.lastSaved = now
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true })
      const temp = `${this.file}.${process.pid}.tmp`
      fs.writeFileSync(temp, `${JSON.stringify(this.state, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
      fs.renameSync(temp, this.file)
    } catch (error) {
      console.warn(`[dsh-pocket] could not save device store: ${error.message}`)
    }
  }

  list() {
    return this.state.devices.map(({ tokenHash: _tokenHash, ...device }) => ({ ...device }))
  }

  get(id) {
    return this.state.devices.find((device) => device.id === id)
  }

  add(name) {
    const token = randomToken(32)
    const now = Date.now()
    const device = {
      id: newId(),
      name: name || '手机',
      tokenHash: sha256(token),
      createdAt: now,
      lastSeenAt: now,
    }
    this.state.devices.push(device)
    this.save(true)
    return { device, token }
  }

  authenticate(token) {
    if (typeof token !== 'string' || token.length < 16) return undefined
    const digest = sha256(token)
    const device = this.state.devices.find((candidate) => safeEqual(candidate.tokenHash, digest))
    if (!device) return undefined
    if (Date.now() - device.lastSeenAt > 5 * 60 * 1000) {
      device.lastSeenAt = Date.now()
      this.save(true)
    }
    return device
  }

  revoke(id) {
    const index = this.state.devices.findIndex((device) => device.id === id)
    if (index < 0) return false
    this.state.devices.splice(index, 1)
    this.save(true)
    return true
  }

  getPreview(sessionId) {
    return this.state.previews[sessionId] || ''
  }

  setPreview(sessionId, preview) {
    if (!preview) return
    if (this.state.previews[sessionId] === preview) return
    this.state.previews[sessionId] = preview
    this.save()
  }

  clearPreviews() {
    this.state.previews = {}
    this.save(true)
  }
}
