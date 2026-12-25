const MAX_TEXT = 240_000

function bounded(text) {
  const value = typeof text === 'string' ? text : ''
  return value.length > MAX_TEXT ? `${value.slice(0, MAX_TEXT)}\n…` : value
}

function contentBlocks(content) {
  return Array.isArray(content) ? content.filter((part) => part && typeof part === 'object') : []
}

export function extractContent(content) {
  let text = ''
  let images = 0
  let files = 0
  const names = []
  for (const part of contentBlocks(content)) {
    if (part.type === 'text' && typeof part.text === 'string') {
      text += part.text
    } else if (part.type === 'image' || part.type === 'image-ref' || part.type === 'image_ref') {
      images += 1
    } else if (part.type === 'file' || part.type === 'file-ref' || part.type === 'file_ref') {
      files += 1
      if (typeof part.name === 'string') names.push(part.name)
    }
  }
  return { text: bounded(text), images, files, names }
}

export function isHumanUserSource(source) {
  if (!source || typeof source !== 'object') return true
  const kind = typeof source.kind === 'string' ? source.kind : ''
  if (!kind) return true
  // DSH records both local typed prompts and Remote prompts as human input.
  // Other `user-*` sources (for example `user-approval`) are host notices that
  // happen to use the user role in the durable log.
  return kind === 'user' || kind === 'user-rpc' || kind === 'human'
}

function visualText(text, images, files, names) {
  const trimmed = text.trim()
  if (trimmed) return trimmed
  const extras = []
  if (images > 0) extras.push(`[图片${images > 1 ? ` ×${images}` : ''}]`)
  if (files > 0) extras.push(files === 1 && names[0] ? `[文件：${names[0]}]` : `[文件 ×${files}]`)
  return extras.join(' ') || '[空消息]'
}

/**
 * Turn raw DSH Session events into the small, mobile-friendly transcript model.
 * Internal runtime context, reasoning, tool calls, and tool output stay on the
 * host; only human prompts and assistant prose reach the phone.
 */
export function normalizeRecords(records) {
  const messages = []
  const pendingCalls = new Map()
  const toolCounts = new Map()
  const seen = new Set()
  let oldestSeq = null
  let newestSeq = null
  let newestMessage = null

  for (const record of records || []) {
    if (!record || typeof record !== 'object') continue
    const event = record.type === 'event' && record.event ? record.event : record
    if (!event || typeof event !== 'object') continue
    const seq = Number(event.seq)
    const hasSeq = Number.isFinite(seq)
    if (hasSeq) {
      if (oldestSeq === null || seq < oldestSeq) oldestSeq = seq
      if (newestSeq === null || seq > newestSeq) newestSeq = seq
    }
    const data = event.data && typeof event.data === 'object' ? event.data : {}

    if (event.type === 'user/message') {
      if (!isHumanUserSource(data.source)) continue
      const parts = extractContent(data.content)
      const key = `u:${hasSeq ? seq : data.id || '?'}`
      if (seen.has(key)) continue
      seen.add(key)
      const message = {
        id: typeof data.id === 'string' ? data.id : `user-${seq}`,
        seq: hasSeq ? seq : null,
        time: Number(event.time) || null,
        role: 'user',
        text: visualText(parts.text, parts.images, parts.files, parts.names),
        images: parts.images,
        files: parts.files,
      }
      messages.push(message)
      newestMessage = message
      continue
    }

    if (event.type === 'assistant/message') {
      const messageData = data.message && typeof data.message === 'object' ? data.message : {}
      const parts = extractContent(messageData.content)
      if (!parts.text.trim() && parts.images === 0 && parts.files === 0) continue
      const key = `a:${hasSeq ? seq : messageData.id || '?'}`
      if (seen.has(key)) continue
      seen.add(key)
      const message = {
        id: typeof messageData.id === 'string' ? messageData.id : `assistant-${seq}`,
        seq: hasSeq ? seq : null,
        time: Number(event.time) || null,
        role: 'assistant',
        text: parts.text.trim() || visualText('', parts.images, parts.files, parts.names),
        images: parts.images,
        files: parts.files,
      }
      messages.push(message)
      newestMessage = message
      continue
    }

    if (event.type === 'tool/call') {
      const name = typeof data.name === 'string' && data.name ? data.name : 'tool'
      toolCounts.set(name, (toolCounts.get(name) || 0) + 1)
      pendingCalls.set(data.callId || `call-${seq}`, { callId: data.callId, name, seq, time: Number(event.time) || null })
      continue
    }

    if (event.type === 'tool/result') {
      const callId = data.callId || data.message?.toolCallId || data.message?.source?.callId
      if (callId) pendingCalls.delete(callId)
    }
  }

  messages.sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0))
  const mostRecentPending = [...pendingCalls.values()].sort((a, b) => (b.seq ?? 0) - (a.seq ?? 0))[0] || null
  const previewSource = newestMessage
  const preview = previewSource ? cleanPreview(previewSource.text) : ''

  return {
    messages,
    preview,
    toolCalls: Object.fromEntries(toolCounts),
    pendingCall: mostRecentPending,
    oldestSeq,
    newestSeq,
  }
}

export function activityFrom(state, normalized) {
  if (!state || !state.running) return null
  if (normalized.pendingCall) {
    return { kind: 'tool', name: normalized.pendingCall.name }
  }
  return { kind: 'thinking' }
}

export function basenameOfPath(value) {
  if (typeof value !== 'string' || !value.trim()) return ''
  const parts = value.replace(/[\\/]+$/, '').split(/[\\/]+/)
  return parts[parts.length - 1] || value
}

function cleanTitle(value) {
  if (typeof value !== 'string') return ''
  return value.replace(/\s+/g, ' ').trim().slice(0, 160)
}

function cleanPreview(value) {
  if (typeof value !== 'string') return ''
  return value
    .replace(/```[\s\S]*?```/g, ' [代码] ')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_~#>]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)
}

export function summaryView(summary, preview = '') {
  const projections = summary?.projections && typeof summary.projections === 'object'
    ? summary.projections
    : undefined
  const values = projections?.values && typeof projections.values === 'object' ? projections.values : {}
  const title = cleanTitle(values.title) || cleanTitle(values.sessionTitle) || ''
  const rawPreview = typeof values.preview === 'string'
    ? values.preview
    : typeof values.lastMessagePreview === 'string'
      ? values.lastMessagePreview
      : ''
  return {
    id: String(summary.sessionId),
    title: title || '未命名对话',
    preview: cleanPreview(preview) || cleanPreview(rawPreview) || '打开查看对话',
    updatedAt: Number(summary.updatedAt) || 0,
    running: Boolean(summary.running),
    blank: Boolean(summary.blank),
    agentAvailable: Boolean(summary.agentAvailable),
    origin: summary.origin || null,
    parentSessionId: summary.parentSessionId || null,
    cwd: summary.cwd || '',
    workspace: basenameOfPath(summary.cwd || ''),
    formatStatus: summary.formatStatus || null,
  }
}
