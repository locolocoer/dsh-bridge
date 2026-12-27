import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createBridge } from './src/bridge.js'

const here = path.dirname(fileURLToPath(import.meta.url))
let packageVersion = '1.2.12'
try {
  packageVersion = JSON.parse(fs.readFileSync(path.join(here, 'package.json'), 'utf8')).version || packageVersion
} catch {}

function readDshVersion() {
  const candidates = []
  if (process.env.DSH_INSTALL_DIR) candidates.push(path.join(process.env.DSH_INSTALL_DIR, 'package.json'))
  try {
    if (process.resourcesPath) candidates.push(path.join(process.resourcesPath, 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', 'dsh', 'package.json'))
  } catch {}
  for (const candidate of candidates) {
    try {
      const manifest = JSON.parse(fs.readFileSync(candidate, 'utf8'))
      if (typeof manifest.version === 'string' && manifest.name === '@deepseek-ai/dsh') return manifest.version
    } catch {}
  }
  return 'unknown'
}

function idOf(value) {
  if (typeof value === 'string') return value
  return value?.sessionId || value?.header?.id || value?.id || value?.agent?.id || value?.agent?.session?.id || null
}

function parentSessionIdOf(value) {
  if (!value || typeof value !== 'object') return null
  const candidates = [
    value.header?.parentSession,
    value.session?.header?.parentSession,
    value.agent?.session?.header?.parentSession,
    value.agent?.header?.parentSession,
    value.summary?.parentSessionId,
    value.parentSessionId,
    value.parentSession,
  ]
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate) return candidate
  }
  return null
}

export const name = 'dsh-pocket-bridge'
export const inject = ['sessionController']

export function apply(ctx, config = {}) {
  let bridge = null
  ctx.effect(() => {
    let disposed = false
    bridge = createBridge({
      ctx,
      controller: ctx.sessionController,
      fileUploads: typeof ctx.get === 'function' ? ctx.get('fileUploads') : ctx.fileUploads,
      attachments: typeof ctx.get === 'function' ? ctx.get('attachments') : ctx.attachments,
      permissionPresets: typeof ctx.get === 'function' ? ctx.get('permissionPresets') : ctx.permissionPresets,
      deepseekAccount: typeof ctx.get === 'function' ? ctx.get('deepseekAccount') : ctx.deepseekAccount,
      modelController: typeof ctx.get === 'function' ? ctx.get('modelController') : ctx.modelController,
      config,
      rootDir: here,
      version: packageVersion,
      dshVersion: readDshVersion(),
    })
    bridge.start().catch((error) => {
      if (!disposed) console.error(`[dsh-pocket] failed to start bridge: ${error?.message || error}`)
    })

    const parentBySession = new Map()
    const notify = (value, reason) => {
      try {
        const id = idOf(value)
        bridge?.notifyChanged(id, reason)
        const parent = parentSessionIdOf(value) || (id ? parentBySession.get(String(id)) : null)
        if (parent) bridge?.notifyChanged(parent, reason)
      } catch {}
    }
    const disposers = [
      ctx.on('session/event', (session, event) => {
        const sessionId = idOf(session)
        const parentId = parentSessionIdOf(session)
        if (parentId && sessionId) parentBySession.set(String(sessionId), parentId)
        try { bridge?.observeSessionEvent(sessionId, event) } catch {}
        notify(sessionId, event?.type || 'session/event')
      }),
      ctx.on('agent/status', (payload) => notify(payload?.agent || payload, 'agent/status')),
      ctx.on('api-session/status', (sessionId) => notify(sessionId, 'api-session/status')),
      ctx.on('api-session/activity', (sessionId) => notify(sessionId, 'api-session/activity')),
      ctx.on('api-session/added', (summary) => notify(summary, 'api-session/added')),
      ctx.on('api-session/removed', (sessionId) => notify(sessionId, 'api-session/removed')),
      ctx.on('approval/request', (request, next) => {
        const current = bridge
        if (!current) return next()
        return current.handleApprovalRequest(request, next)
      }, { prepend: true }),
      ctx.on('user-questions/request', (request, next) => {
        const current = bridge
        if (!current) return next()
        return current.handleUserQuestionsRequest(request, next)
      }, { prepend: true }),
      ctx.on('workspace/session-archived', () => notify('*', 'sessions-archived')),
      ctx.on('workspace/session-unarchiving', () => notify('*', 'sessions-unarchiving')),
    ]

    return () => {
      disposed = true
      for (const dispose of disposers) {
        try {
          dispose?.()
        } catch {}
      }
      const current = bridge
      bridge = null
      current?.close().catch(() => {})
    }
  }, 'dsh-pocket-bridge: local HTTP bridge and Session feed')
}
