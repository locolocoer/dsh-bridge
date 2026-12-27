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
  const attachments = []
  for (const part of contentBlocks(content)) {
    if (part.type === 'text' && typeof part.text === 'string') {
      text += part.text
    } else if (part.type === 'image' || part.type === 'image-ref' || part.type === 'image_ref') {
      images += 1
      const attachment = normalizeAttachment('image', part)
      if (attachment) attachments.push(attachment)
    } else if (part.type === 'file' || part.type === 'file-ref' || part.type === 'file_ref') {
      files += 1
      const attachment = normalizeAttachment('file', part)
      if (attachment) {
        attachments.push(attachment)
        names.push(attachment.name)
      } else if (typeof part.name === 'string') {
        names.push(part.name)
      }
    }
  }
  return { text: bounded(text), images, files, names, attachments }
}

function normalizeAttachment(kind, part) {
  const source = part.attachment && typeof part.attachment === 'object' ? part.attachment : part
  const attachmentId = typeof source.attachmentId === 'string' ? source.attachmentId : ''
  if (!attachmentId) return null
  const name = typeof source.name === 'string' && source.name ? source.name.slice(0, 300) : ''
  if (kind === 'image') {
    const attachment = {
      type: 'image',
      attachmentId,
      mediaType: typeof source.mediaType === 'string' ? source.mediaType : '',
      bytes: Number(source.bytes) || 0,
      width: Number(source.width) || 0,
      height: Number(source.height) || 0,
    }
    if (name) attachment.name = name
    if (source.originalDimensions && typeof source.originalDimensions === 'object') {
      const dimensions = {
        width: Number(source.originalDimensions.width) || 0,
        height: Number(source.originalDimensions.height) || 0,
      }
      if (dimensions.width > 0 && dimensions.height > 0) attachment.originalDimensions = dimensions
    }
    return attachment
  }
  return {
    type: 'file',
    attachmentId,
    name: name || '未命名文件',
    bytes: Number(source.bytes) || 0,
  }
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

const TOOL_TITLE_LIMIT = 160
const TOOL_DETAIL_LIMIT = 320
const TOOL_OUTPUT_LIMIT = 1200
const PROGRESS_MAX_ENTRIES = 40
const SECRET_ARGUMENT_KEY = /(token|secret|password|passwd|api_?key|authorization|cookie|credential|private_?key)/i

function stripTerminalFormatting(value) {
  return String(value ?? '')
    .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
}

function redactToolSecrets(value) {
  return value
    .replace(/\bsk-[A-Za-z0-9_-]{16,}\b/g, 'sk-[已隐藏]')
    .replace(/\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g, '[已隐藏密钥]')
    .replace(/\bAKIA[0-9A-Z]{16}\b/g, '[已隐藏密钥]')
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{12,}/gi, '$1[已隐藏]')
}

function cleanToolText(value) {
  return redactToolSecrets(stripTerminalFormatting(value))
}

function clipInline(value, max = TOOL_DETAIL_LIMIT) {
  const text = cleanToolText(value).replace(/\s+/g, ' ').trim()
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

function clipBlock(value, max = TOOL_OUTPUT_LIMIT) {
  const text = cleanToolText(value).trim()
  return text.length > max ? `${text.slice(0, max)}…` : text
}

function firstLineOf(value, max = 260) {
  const line = cleanToolText(value).split('\n').map((item) => item.trim()).find(Boolean) || ''
  return clipInline(line, max)
}

function fileLabel(value) {
  const text = String(value || '').replace(/[\\/]+$/, '')
  const parts = text.split(/[\\/]+/)
  return parts[parts.length - 1] || ''
}

function parseToolArguments(raw) {
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw)
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
    } catch {
      return { _raw: raw }
    }
  }
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
}

function firstStringArg(args, ...keys) {
  for (const key of keys) {
    if (typeof args[key] === 'string' && args[key].trim()) return args[key]
  }
  return ''
}

function summarizeToolArgs(args) {
  const parts = []
  for (const [key, value] of Object.entries(args || {})) {
    if (key === 'description' || key === 'title' || key === 'label') continue
    if (SECRET_ARGUMENT_KEY.test(key)) {
      parts.push(`${key}: [已隐藏]`)
      continue
    }
    let text = ''
    if (typeof value === 'string') text = value
    else if (value === null || value === undefined) continue
    else {
      try { text = JSON.stringify(value) } catch { text = '' }
    }
    text = clipInline(text, 100)
    if (text) parts.push(`${key}: ${text}`)
    if (parts.length >= 6) break
  }
  return clipInline(parts.join(' · '), TOOL_DETAIL_LIMIT)
}

function describeToolCall(name, args) {
  const description = clipInline(firstStringArg(args, 'description', 'title', 'label'), TOOL_TITLE_LIMIT)
  const path = firstStringArg(args, 'file_path', 'path', 'target_file', 'notebook_path')
  let title = ''
  let detail = ''
  switch (name) {
    case 'pwsh':
    case 'bash':
    case 'shell':
    case 'terminal': {
      const command = firstStringArg(args, 'command', 'cmd', 'script', 'code')
      const lineCount = cleanToolText(command).split('\n').filter((line) => line.trim()).length
      title = description || '运行命令'
      detail = command ? firstLineOf(command) + (lineCount > 1 ? ` · 共 ${lineCount} 行` : '') : summarizeToolArgs(args)
      break
    }
    case 'read': {
      title = description || `读取 ${fileLabel(path) || '文件'}`
      detail = path
      const offset = Number(args.offset)
      const limit = Number(args.limit)
      if (Number.isFinite(offset) || Number.isFinite(limit)) detail += ` · 行 ${Number.isFinite(offset) ? offset : 1}${Number.isFinite(limit) ? `–${(Number.isFinite(offset) ? offset : 1) + limit - 1}` : '+'}`
      break
    }
    case 'read_image':
      title = description || `查看图片 ${fileLabel(path) || ''}`.trim()
      detail = path
      break
    case 'write': {
      title = description || `写入 ${fileLabel(path) || '文件'}`
      const bytes = typeof args.content === 'string' ? args.content.length : 0
      detail = path + (bytes ? ` · ${bytes} 字符` : '')
      break
    }
    case 'apply_patch': {
      const patch = typeof args.input === 'string' ? args.input : ''
      const files = []
      const actions = new Set()
      let added = 0
      let removed = 0
      for (const line of patch.split('\n')) {
        const match = /^\*\*\* (Add|Update|Delete) File: (.+)$/.exec(line.trim())
        if (match) {
          const file = match[2].trim()
          if (file && !files.includes(file)) files.push(file)
          actions.add(match[1])
          continue
        }
        if (line.startsWith('+') && !line.startsWith('+++')) added += 1
        else if (line.startsWith('-') && !line.startsWith('---')) removed += 1
      }
      const verb = actions.size === 1 ? ({ Add: '新增', Update: '修改', Delete: '删除' }[Array.from(actions)[0]]) : '修改'
      title = description || (files.length ? `${verb} ${files.length} 个文件` : '修改文件')
      const shown = files.slice(0, 3).map(fileLabel).filter(Boolean).join('、')
      detail = (shown || summarizeToolArgs(args)) + (files.length > 3 ? ` 等 ${files.length} 个文件` : '')
      if (added || removed) detail += ` · +${added} −${removed} 行`
      break
    }
    case 'grep': {
      const pattern = firstStringArg(args, 'pattern', 'query', 'regex')
      title = description || `搜索 “${clipInline(pattern, 48)}”`
      detail = [path, firstStringArg(args, 'include') ? `类型 ${args.include}` : ''].filter(Boolean).join(' · ')
      break
    }
    case 'glob': {
      const pattern = firstStringArg(args, 'pattern')
      title = description || `查找 ${clipInline(pattern, 60)}`
      detail = path
      break
    }
    case 'present': {
      const files = Array.isArray(args.files) ? args.files : []
      title = description || `展示 ${files.length} 个文件`
      const names = files.slice(0, 3).map((file) => fileLabel(file && (file.path || file.name))).filter(Boolean)
      detail = names.join('、') + (files.length > 3 ? ` 等 ${files.length} 个文件` : '')
      break
    }
    case 'todo_write': {
      const todos = Array.isArray(args.todos) ? args.todos : []
      const counts = { pending: 0, in_progress: 0, completed: 0 }
      for (const todo of todos) if (todo && counts[todo.status] !== undefined) counts[todo.status] += 1
      title = description || `更新待办（${todos.length} 项）`
      detail = [`待办 ${counts.pending}`, `进行中 ${counts.in_progress}`, `完成 ${counts.completed}`].join(' · ')
      break
    }
    case 'ask_user_question': {
      const questions = Array.isArray(args.questions) ? args.questions : []
      const first = questions[0] && typeof questions[0] === 'object' ? questions[0] : {}
      title = description || ('向你提问' + (first.header ? ` · ${clipInline(first.header, 48)}` : ''))
      detail = first.question ? clipInline(first.question, TOOL_DETAIL_LIMIT) : `${questions.length} 个问题`
      break
    }
    case 'web_fetch': {
      const url = firstStringArg(args, 'url')
      let host = ''
      try { host = new URL(url).host } catch {}
      title = description || `打开 ${host || '链接'}`
      detail = url
      break
    }
    case 'web_search': {
      const queries = Array.isArray(args.queries) ? args.queries.filter((item) => typeof item === 'string') : []
      title = description || '搜索网页'
      detail = queries.join('；')
      break
    }
    case 'skill': {
      const skillName = firstStringArg(args, 'name')
      title = description || ('加载技能' + (skillName ? ` · ${skillName}` : ''))
      break
    }
    case 'cordis_inspect':
      title = description || '查看 DSH 接口'
      detail = summarizeToolArgs(args)
      break
    case 'job_output':
      title = description || (args.wait === true ? '等待后台任务输出' : '读取后台任务输出')
      detail = firstStringArg(args, 'job_id') + (args.timeout_ms ? ` · 最长 ${args.timeout_ms} ms` : '')
      break
    case 'job_kill':
      title = description || '停止后台任务'
      detail = [firstStringArg(args, 'job_id'), firstStringArg(args, 'reason')].filter(Boolean).join(' · ')
      break
    case 'create_goal':
      title = description || '创建目标'
      detail = firstStringArg(args, 'objective')
      break
    case 'update_goal':
      title = description || ('更新目标' + (firstStringArg(args, 'action') ? ` · ${args.action}` : ''))
      detail = firstStringArg(args, 'goal_id')
      break
    case 'get_goal':
      title = description || '读取当前目标'
      break
    case 'plugin_manager':
      title = description || ('插件管理' + (firstStringArg(args, 'action') ? ` · ${args.action}` : ''))
      detail = firstStringArg(args, 'target')
      break
    case 'load_workspace_dependencies':
      title = description || '加载工作区依赖'
      break
    default:
      title = description || name || '工具'
      detail = summarizeToolArgs(args)
  }
  return {
    title: clipInline(title || description || name || '工具', TOOL_TITLE_LIMIT),
    detail: clipInline(detail, TOOL_DETAIL_LIMIT),
  }
}

function describeToolResult(data) {
  const message = data && data.message && typeof data.message === 'object' ? data.message : {}
  const parts = Array.isArray(message.content) ? message.content : Array.isArray(data && data.content) ? data.content : []
  const text = cleanToolText(parts
    .filter((part) => part && part.type === 'text' && typeof part.text === 'string')
    .map((part) => part.text)
    .join('\n')).trim()
  return {
    preview: clipBlock(text, TOOL_OUTPUT_LIMIT),
    chars: text.length,
    lines: text ? text.split('\n').length : 0,
    truncated: text.length > TOOL_OUTPUT_LIMIT,
    isError: Boolean(message.isError ?? (data && data.isError)),
  }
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
  const toolEntries = new Map()
  let progress = null
  const beginProgress = (turn, time) => {
    progress = {
      turn: Number.isFinite(Number(turn)) ? Number(turn) : null,
      startedAt: time || null,
      updatedAt: time || null,
      endedAt: null,
      step: null,
      entries: [],
      totalToolCalls: 0,
      omittedEarlier: 0,
    }
    toolEntries.clear()
    return progress
  }
  const ensureProgress = (turn, time) => {
    const numericTurn = Number.isFinite(Number(turn)) ? Number(turn) : null
    if (!progress || (numericTurn !== null && progress.turn !== null && numericTurn !== progress.turn)) {
      return beginProgress(numericTurn, time)
    }
    return progress
  }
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
    const eventTime = Number(event.time) || null

    if (event.type === 'turn/start') {
      beginProgress(data.turn, eventTime)
    } else if (event.type === 'turn/end') {
      if (progress && (progress.turn === null || progress.turn === Number(data.turn))) {
        progress.endedAt = eventTime || progress.endedAt
        progress.updatedAt = eventTime || progress.updatedAt
      }
    } else if (event.type === 'step/start' || event.type === 'step/end') {
      if (progress && (progress.turn === null || progress.turn === Number(data.turn))) {
        if (event.type === 'step/start' && Number.isFinite(Number(data.step))) progress.step = Number(data.step)
        progress.updatedAt = eventTime || progress.updatedAt
      }
    } else if (event.type === 'assistant/message') {
      if (progress && (progress.turn === null || progress.turn === Number(data.turn))) {
        if (Number.isFinite(Number(data.step))) progress.step = Number(data.step)
        progress.updatedAt = eventTime || progress.updatedAt
      }
    } else if (event.type === 'tool/call') {
      const current = ensureProgress(data.turn, eventTime)
      const callId = typeof data.callId === 'string' && data.callId ? data.callId : `call-${hasSeq ? seq : current.entries.length}`
      if (!toolEntries.has(callId)) {
        const name = typeof data.name === 'string' && data.name ? data.name.slice(0, 80) : 'tool'
        const view = describeToolCall(name, parseToolArguments(data.arguments))
        const entry = {
          id: callId,
          name,
          title: view.title,
          detail: view.detail,
          status: 'running',
          startedAt: eventTime,
          finishedAt: null,
          durationMs: null,
          step: Number.isFinite(Number(data.step)) ? Number(data.step) : null,
          seq: hasSeq ? seq : null,
        }
        current.entries.push(entry)
        toolEntries.set(callId, entry)
        current.totalToolCalls += 1
        if (entry.step != null) current.step = entry.step
        while (current.entries.length > PROGRESS_MAX_ENTRIES) {
          current.entries.shift()
          current.omittedEarlier += 1
        }
      }
      if (current.startedAt == null) current.startedAt = eventTime
      current.updatedAt = eventTime || current.updatedAt
    } else if (event.type === 'tool/result') {
      const callId = data.callId || data.message?.toolCallId || data.message?.source?.callId
      const entry = callId ? toolEntries.get(callId) : null
      if (entry) {
        const result = describeToolResult(data)
        entry.status = result.isError ? 'error' : 'done'
        entry.finishedAt = eventTime
        entry.durationMs = entry.startedAt != null && eventTime != null ? Math.max(0, eventTime - entry.startedAt) : null
        entry.output = { preview: result.preview, chars: result.chars, lines: result.lines, truncated: result.truncated }
        if (progress) progress.updatedAt = eventTime || progress.updatedAt
      }
    }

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
        hasText: Boolean(parts.text.trim()),
        attachments: parts.attachments,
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
        hasText: Boolean(parts.text.trim()),
        attachments: parts.attachments,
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
  if (progress && progress.startedAt == null) {
    progress.startedAt = progress.entries[0]?.startedAt ?? progress.updatedAt ?? null
  }

  return {
    messages,
    preview,
    toolCalls: Object.fromEntries(toolCounts),
    pendingCall: mostRecentPending,
    progress,
    oldestSeq,
    newestSeq,
  }
}

export function activityFrom(state, normalized) {
  if (!state || !state.running) return null
  if (normalized.pendingCall) {
    const current = normalized.progress && Array.isArray(normalized.progress.entries)
      ? [...normalized.progress.entries].reverse().find((entry) => entry.status === 'running')
      : null
    return {
      kind: 'tool',
      name: normalized.pendingCall.name,
      ...(current && current.title ? { title: current.title } : {}),
    }
  }
  return { kind: 'thinking' }
}

export function progressFrom(state, normalized) {
  const progress = normalized && normalized.progress
  if (!progress) return null
  const running = Boolean(state && state.running)
  const entries = Array.isArray(progress.entries) ? progress.entries : []
  if (!entries.length && !running) return null
  const now = Date.now()
  const lastTime = progress.endedAt || progress.updatedAt || progress.startedAt || now
  const startedAt = progress.startedAt || null
  const active = [...entries].reverse().find((entry) => entry.status === 'running') || null
  return {
    running,
    turn: progress.turn ?? null,
    step: progress.step ?? null,
    startedAt,
    updatedAt: progress.updatedAt ?? null,
    endedAt: running ? null : (progress.endedAt || progress.updatedAt || null),
    elapsedMs: startedAt ? Math.max(0, (running ? now : lastTime) - startedAt) : 0,
    totalToolCalls: progress.totalToolCalls || entries.length,
    omittedEarlier: progress.omittedEarlier || 0,
    phase: running ? (active ? 'tool' : 'thinking') : 'idle',
    current: active ? { id: active.id, name: active.name, title: active.title, detail: active.detail || '', step: active.step, startedAt: active.startedAt } : null,
    entries,
  }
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

function cleanModelSelection(value) {
  if (!value || typeof value !== 'object' || typeof value.provider !== 'string' || !value.provider || typeof value.model !== 'string' || !value.model) return null
  const selection = { provider: value.provider.slice(0, 200), model: value.model.slice(0, 300) }
  if (typeof value.reasoningEffort === 'string' && value.reasoningEffort) selection.reasoningEffort = value.reasoningEffort.slice(0, 120)
  return selection
}

function modelSelectionView(value) {
  if (!value || typeof value !== 'object') return null
  const lastUsed = cleanModelSelection(value.lastUsed)
  const next = cleanModelSelection(value.next)
  return lastUsed || next ? { lastUsed, next } : null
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
  const permission = values.permissions && typeof values.permissions === 'object'
    && typeof values.permissions.currentValue === 'string'
    ? values.permissions.currentValue
    : null
  const modelSelection = modelSelectionView(values.modelSelection)
  return {
    id: String(summary.sessionId),
    title: title || '未命名对话',
    preview: cleanPreview(preview) || cleanPreview(rawPreview) || '打开查看对话',
    updatedAt: Number(summary.updatedAt) || 0,
    running: Boolean(summary.running),
    blank: Boolean(summary.blank),
    permission,
    modelSelection,
    agentAvailable: Boolean(summary.agentAvailable),
    origin: summary.origin || null,
    parentSessionId: summary.parentSessionId || null,
    cwd: summary.cwd || '',
    workspace: basenameOfPath(summary.cwd || ''),
    formatStatus: summary.formatStatus || null,
  }
}
