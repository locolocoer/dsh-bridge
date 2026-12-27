(function () {
  'use strict'

  var MD = window.DSHPocketMarkdown
  var STORAGE = {
    config: 'dshpocket.config.v1',
    sessions: 'dshpocket.sessions.v1',
    drafts: 'dshpocket.drafts.v1',
    lastServer: 'dshpocket.lastServer.v1',
    deviceName: 'dshpocket.deviceName.v1',
    collapsedWorkspaces: 'dshpocket.collapsedWorkspaces.v1',
    theme: 'dshpocket.theme.v1',
  }

  function byId(id) { return document.getElementById(id) }
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (char) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]
    })
  }

  function loadStored(key, fallback) {
    try {
      var raw = localStorage.getItem(key)
      return raw == null ? fallback : JSON.parse(raw)
    } catch (error) { return fallback }
  }
  function saveStored(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)) } catch (error) {}
  }
  function removeStored(key) {
    try { localStorage.removeItem(key) } catch (error) {}
  }

  function normalizeBaseUrl(value) {
    var raw = String(value == null ? '' : value).trim()
    if (!raw) return null
    if (!/^https?:\/\//i.test(raw)) raw = 'http://' + raw
    try {
      var url = new URL(raw)
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
      if (!url.hostname) return null
      var pathname = url.pathname.replace(/\/+$/, '')
      return url.origin + (pathname === '/' ? '' : pathname)
    } catch (error) { return null }
  }

  function currentBaseUrl() {
    if (window.location.protocol !== 'http:' && window.location.protocol !== 'https:') return null
    var pathname = window.location.pathname.replace(/\/+$/, '').replace(/\/m(?:\/index\.html)?$/, '')
    return normalizeBaseUrl(window.location.origin + (pathname === '/' ? '' : pathname))
  }

  function normalizeCode(value) {
    return String(value == null ? '' : value).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)
  }
  function formatCode(value) {
    var raw = normalizeCode(value)
    return raw.length > 4 ? raw.slice(0, 4) + '-' + raw.slice(4) : raw
  }

  function parsePairLink(value) {
    var raw = String(value == null ? '' : value).trim()
    if (!raw) return null
    try {
      if (/^dshpocket:\/\//i.test(raw)) {
        var deep = new URL(raw.replace(/^dshpocket:\/\//i, 'https://'))
        var base = normalizeBaseUrl(deep.searchParams.get('url'))
        var code = normalizeCode(deep.searchParams.get('code'))
        return base ? { baseUrl: base, code: code } : null
      }
      var parsed = new URL(raw)
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
      var hash = parsed.hash || ''
      var match = /(?:^|[#&?])pair=([^&]+)/.exec(hash)
      var linkCode = match ? decodeURIComponent(match[1]) : (parsed.searchParams.get('code') || parsed.searchParams.get('pair') || '')
      var linkPath = parsed.pathname.replace(/\/+$/, '').replace(/\/m(?:\/index\.html)?$/, '')
      var baseUrl = normalizeBaseUrl(parsed.origin + (linkPath === '/' ? '' : linkPath))
      return baseUrl ? { baseUrl: baseUrl, code: normalizeCode(linkCode) } : null
    } catch (error) { return null }
  }

  function sanitizeConfig(value) {
    if (!value || typeof value !== 'object') return null
    var baseUrl = normalizeBaseUrl(value.baseUrl)
    if (!baseUrl || typeof value.token !== 'string' || value.token.length < 16) return null
    return {
      baseUrl: baseUrl,
      token: value.token,
      device: value.device && typeof value.device === 'object' ? value.device : { id: '', name: '我的手机' },
      server: value.server && typeof value.server === 'object' ? value.server : { name: '我的电脑' },
      pairedAt: Number(value.pairedAt) || Date.now(),
    }
  }

  function errorMessage(error) {
    var code = error && error.code
    if (code === 'pair_code_invalid') return '配对码不正确或已过期，请查看电脑上最新生成的配对码。'
    if (code === 'too_many_attempts') return '尝试次数有点多，请等一分钟再试。'
    if (code === 'unauthorized') return '这台手机的配对已经失效，请重新连接。'
    if (code === 'empty_message') return '消息内容不能为空。'
    if (code === 'message_too_long') return error.message || '消息太长了。'
    if (code === 'session/not-found') return '找不到这段会话，它可能已经被移除。'
    if (code === 'session/agent-busy' || code === 'session/writer-held') return '这段会话正被其他操作占用，请稍后再试。'
    if (code === 'NO_CONFIG') return '请先连接你的电脑。'
    if (code === 'TIMEOUT' || code === 'TimeoutError' || (error && error.name === 'AbortError')) return '等待电脑回应超时，请检查 Wi-Fi 后再试。'
    if (error && error.isNetwork) return '连接不上这台电脑。请确认 DSH 正在运行、网络可用；走 FRP 时请确认公网域名可访问。'
    return (error && error.message) || '出了点小问题，请稍后再试。'
  }

  function makeError(message, code, extra) {
    var error = new Error(message)
    error.code = code || 'UNKNOWN'
    if (extra) Object.keys(extra).forEach(function (key) { error[key] = extra[key] })
    return error
  }

  function randomId() {
    var bytes = new Uint8Array(8)
    try { window.crypto.getRandomValues(bytes) } catch (error) {
      for (var i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256)
    }
    var out = ''
    for (var j = 0; j < bytes.length; j += 1) out += ('0' + bytes[j].toString(36)).slice(-2)
    return 'm-' + Date.now().toString(36) + '-' + out
  }

  function hashText(value) {
    var text = String(value)
    var hash = 2166136261
    for (var i = 0; i < text.length; i += 1) {
      hash ^= text.charCodeAt(i)
      hash = Math.imul(hash, 16777619)
    }
    return (hash >>> 0).toString(36)
  }

  function timeZoneGuess() {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Shanghai' } catch (error) { return 'Asia/Shanghai' }
  }

  function pad2(value) { return String(value).padStart(2, '0') }
  function sameDay(a, b) {
    var left = new Date(a), right = new Date(b)
    return left.getFullYear() === right.getFullYear() && left.getMonth() === right.getMonth() && left.getDate() === right.getDate()
  }
  function relativeTime(ms) {
    if (!ms) return ''
    var date = new Date(Number(ms)), now = new Date()
    if (isNaN(date.getTime())) return ''
    if (sameDay(date, now)) return pad2(date.getHours()) + ':' + pad2(date.getMinutes())
    var yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
    if (sameDay(date, yesterday)) return '昨天'
    var days = (now.getTime() - date.getTime()) / 86400000
    if (days > 0 && days < 7) return '周' + '日一二三四五六'.charAt(date.getDay())
    if (date.getFullYear() === now.getFullYear()) return (date.getMonth() + 1) + '月' + date.getDate() + '日'
    return date.getFullYear() + '年' + (date.getMonth() + 1) + '月' + date.getDate() + '日'
  }
  function dayLabel(ms) {
    var date = new Date(Number(ms)), now = new Date()
    if (isNaN(date.getTime())) return ''
    if (sameDay(date, now)) return '今天'
    var yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
    if (sameDay(date, yesterday)) return '昨天'
    var week = '日一二三四五六'.charAt(date.getDay())
    if (date.getFullYear() === now.getFullYear()) return (date.getMonth() + 1) + '月' + date.getDate() + '日 · 周' + week
    return date.getFullYear() + '年' + (date.getMonth() + 1) + '月' + date.getDate() + '日'
  }
  function timeOnly(ms) {
    var date = new Date(Number(ms))
    if (!ms || isNaN(date.getTime())) return ''
    return pad2(date.getHours()) + ':' + pad2(date.getMinutes())
  }
  function dayKey(ms) {
    var date = new Date(Number(ms))
    if (isNaN(date.getTime())) return ''
    return date.getFullYear() + '-' + (date.getMonth() + 1) + '-' + date.getDate()
  }
  function escapeHtml(value) { return esc(value) }

  var storedSessions = loadStored(STORAGE.sessions, null)
  var storedConfig = sanitizeConfig(loadStored(STORAGE.config, null))
  var storedCollapsed = loadStored(STORAGE.collapsedWorkspaces, {})
  var themeMedia = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : null
  var initialHash = window.location.hash || ''

  var state = {
    config: storedConfig,
    sessions: storedSessions && Array.isArray(storedSessions.sessions) ? storedSessions.sessions : [],
    sessionsAt: storedSessions ? Number(storedSessions.savedAt) || 0 : 0,
    sessionsLoaded: false,
    sessionsError: null,
    sessionsFetchPromise: null,
    lastServerUrl: loadStored(STORAGE.lastServer, '') || '',
    filter: 'all',
    query: '',
    collapsedWorkspaces: storedCollapsed && typeof storedCollapsed === 'object' && !Array.isArray(storedCollapsed) ? storedCollapsed : {},
    themePreference: normalizeThemePreference(loadStored(STORAGE.theme, 'system')),
    online: false,
    netKnown: false,
    route: { name: 'boot' },
    sse: { abort: null, connected: false, attempt: 0, retryTimer: null, refreshTimer: null },
    chat: {
      id: null, detail: null, error: null, loading: false, detailLoading: false,
      olderLoading: false, signature: '', pending: [], drafts: loadStored(STORAGE.drafts, {}) || {},
      sendMode: 'queue', sendBusy: false, fromList: false, lastFetch: 0, awaitingSendSince: 0,
      lastPendingLen: 0, uploadDrafts: [], uploadInFlight: [],
    },
    ui: { sheet: null, newCwd: '', projects: [], newBusy: false, scanBusy: false, voiceBusy: false, voiceRecognition: null },
    file: { open: false, ref: null, trigger: null, requestId: 0, loading: false, error: null, blob: null, blobUrl: '', text: '', downloadBusy: false },
    permissions: { sessionId: null, catalog: null, current: '', loading: false, error: null, pendingPreset: null, busy: false },
    approvals: [], approvalsAt: 0, approvalsFetchPromise: null, approvalBusy: false,
    questions: [], questionsAt: 0, questionsFetchPromise: null, questionBusy: false, questionError: null, questionDraft: null, questionViewSig: '',
    quota: { data: null, loading: false, error: null, loadedAt: 0, fetchPromise: null },
    models: { data: null, loading: false, error: null, fetchPromise: null, busy: false, selectError: null, pending: null },
    booted: false,
    toastTimer: null,
  }
  var elements = {}
  var tickHandle = null

  function setupElements() {
    ;[
      'app', 'boot', 'connectView', 'connectForm', 'serverUrlInput', 'pairCodeInput', 'connectError',
      'connectSubmit', 'connectSubmitText', 'importLinkBtn', 'scanCodeBtn', 'listView', 'serverChip', 'serverChipText',
      'settingsBtn', 'listKicker', 'newSessionBtn', 'runSummary', 'refreshListBtn', 'searchInput',
      'clearSearchBtn', 'filterRow', 'countAll', 'countRunning', 'listBanner', 'listBannerText', 'listBannerBtn',
      'approvalListBanner', 'approvalListBannerText',
      'questionListBanner', 'questionListBannerText', 'questionPanel', 'questionList', 'questionQueueText', 'questionError', 'questionSubmitBtn',
      'listScroll', 'sessionList', 'chatView', 'chatBackBtn', 'chatTitle', 'chatSub', 'chatSubText', 'stopBtn',
      'chatRefreshBtn', 'chatBanner', 'chatBannerText', 'chatBannerBtn', 'chatScroll', 'chatInner',
      'approvalPanel', 'approvalTool', 'approvalReason', 'approvalRejectBtn', 'approvalAllowBtn', 'approvalQueueText',
      'composerModeRow', 'modeToggle', 'modeToggleText', 'queueHint', 'composerAttachments', 'attachBtn', 'fileInput', 'composerInput', 'voiceBtn', 'sendBtn', 'composerFoot',
      'permissionChip', 'permissionChipText',
      'sheetBackdrop', 'newSheet', 'newSheetCloseBtn', 'newProjectList', 'newProjectNote', 'newCancelBtn',
      'newCreateBtn', 'settingsSheet', 'settingsCloseBtn', 'settingsServerName', 'settingsDeviceName',
      'settingsOnline', 'settingsUrl', 'settingsBridgeVersion', 'settingsDshVersion', 'settingsDeviceId',
      'quotaCard', 'quotaAccountName', 'quotaAccountMeta', 'quotaRefreshBtn', 'quotaBalance', 'quotaBonus',
      'quotaNote', 'quotaActions', 'quotaUsageLink', 'quotaTopUpLink',
      'composerModelRow', 'modelChip', 'modelChipText', 'effortChip', 'effortChipText',
      'modelSheet', 'modelSheetCloseBtn', 'modelOptions', 'effortSheet', 'effortSheetCloseBtn', 'effortSheetSubtitle', 'effortOptions',
      'disconnectBtn', 'themeControl', 'permissionSheet', 'permissionSheetCloseBtn', 'permissionOptions', 'permissionSheetNote',
      'permissionConfirm', 'permissionConfirmTitle', 'permissionConfirmText', 'permissionAck', 'permissionConfirmCancel',
      'permissionConfirmEnable',
      'fileViewer', 'fileViewerCloseBtn', 'fileViewerTitle', 'fileViewerSub',
      'fileViewerDownloadBtn', 'fileViewerBody', 'toast',
    ].forEach(function (id) { elements[id] = byId(id) })
  }

  function showToast(message) {
    if (!elements.toast) return
    elements.toast.textContent = message
    elements.toast.classList.add('is-visible')
    clearTimeout(state.toastTimer)
    state.toastTimer = setTimeout(function () { elements.toast.classList.remove('is-visible') }, 2500)
  }

  function showOnly(name) {
    elements.connectView.hidden = name !== 'connect'
    elements.listView.hidden = name !== 'list'
    elements.chatView.hidden = name !== 'chat'
    elements.app.dataset.view = name
    if (name !== 'boot') {
      elements.boot.classList.add('is-done')
      state.booted = true
    }
  }

  /* ---------------- network ---------------- */

  function setOnline(value) {
    var wasKnown = state.netKnown
    var wasOnline = state.online
    state.netKnown = true
    state.online = Boolean(value)
    if (!state.online && wasOnline) {
      // A failed API request usually means the LAN path dropped. Let the
      // background poller prove it is back and rebuild the event stream then.
      state.sse.connected = false
    } else if (state.online && wasKnown && !wasOnline && state.config) {
      startEvents()
    }
    updateConnectionUi()
  }

  function updateConnectionUi() {
    var offline = state.netKnown && !state.online && Boolean(state.config)
    if (elements.serverChip) {
      elements.serverChip.classList.toggle('is-offline', offline)
      elements.serverChipText.textContent = !state.config ? '未连接' : offline ? '连接中断' : (state.config.server && state.config.server.name) || '已连接'
    }
    if (elements.listBanner) {
      elements.listBanner.hidden = !offline
      if (offline) elements.listBannerText.textContent = '与电脑的连接中断，正在重试…'
    }
    if (elements.chatBanner) {
      elements.chatBanner.hidden = !(offline && state.route.name === 'chat')
      if (offline) elements.chatBannerText.textContent = '连接中断，正在尝试重新连接电脑…'
    }
    if (elements.settingsOnline) {
      elements.settingsOnline.classList.toggle('is-offline', offline)
      elements.settingsOnline.querySelector('span').textContent = offline ? '离线' : '在线'
    }
  }

  /* ---------------- appearance ---------------- */

  function normalizeThemePreference(value) {
    return value === 'light' || value === 'dark' ? value : 'system'
  }

  function updateThemeControl() {
    if (!elements.themeControl) return
    var options = elements.themeControl.querySelectorAll('[data-theme-preference]')
    for (var i = 0; i < options.length; i += 1) {
      var active = options[i].dataset.themePreference === state.themePreference
      options[i].classList.toggle('is-active', active)
      options[i].setAttribute('aria-checked', active ? 'true' : 'false')
    }
  }

  function applyTheme() {
    var dark = state.themePreference === 'dark' || (state.themePreference === 'system' && Boolean(themeMedia && themeMedia.matches))
    var resolved = dark ? 'dark' : 'light'
    document.documentElement.dataset.theme = resolved
    var meta = document.querySelector('meta[name="theme-color"]')
    if (meta) {
      var bg = ''
      try { bg = window.getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() } catch (error) {}
      meta.setAttribute('content', bg || (dark ? '#000000' : '#f2f2f7'))
    }
    updateThemeControl()
  }

  async function apiFetch(pathname, options) {
    options = options || {}
    if (!state.config) throw makeError('No connection', 'NO_CONFIG')
    var controller = new AbortController()
    var timedOut = false
    var timeout = options.timeout || 18000
    var timer = setTimeout(function () { timedOut = true; controller.abort() }, timeout)
    var onAbort = null
    if (options.signal) {
      if (options.signal.aborted) controller.abort()
      else {
        onAbort = function () { controller.abort() }
        options.signal.addEventListener('abort', onAbort, { once: true })
      }
    }
    var headers = {}
    if (options.auth !== false) headers.Authorization = 'Bearer ' + state.config.token
    var init = { method: options.method || 'GET', headers: headers, cache: 'no-store', signal: controller.signal }
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json'
      init.body = JSON.stringify(options.body)
    }
    try {
      var response = await fetch(state.config.baseUrl + pathname, init)
      var data = null
      try { data = await response.json() } catch (error) {}
      if (response.status === 401 && options.auth !== false) {
        handleUnauthorized()
        throw makeError('Paired device token expired', 'UNAUTHORIZED', { status: 401 })
      }
      if (!response.ok) {
        var message = data && data.message ? data.message : '电脑返回了错误（' + response.status + '）'
        throw makeError(message, (data && data.error) || ('HTTP_' + response.status), { status: response.status })
      }
      if (options.auth !== false) setOnline(true)
      return data
    } catch (error) {
      if (error && (error.code === 'UNAUTHORIZED' || (typeof error.code === 'string' && error.code.indexOf('HTTP_') === 0))) throw error
      if (error && error.code && error.code !== 'UNKNOWN' && error.name === 'Error' && error.status) throw error
      if (timedOut) {
        if (options.auth !== false) setOnline(false)
        throw makeError('Request timed out', 'TIMEOUT', { isNetwork: true })
      }
      if (error && error.name === 'AbortError' && options.signal && options.signal.aborted) throw makeError('Aborted', 'ABORTED')
      if (options.auth !== false) setOnline(false)
      throw makeError('Network request failed', 'NETWORK', { isNetwork: true })
    } finally {
      clearTimeout(timer)
      if (options.signal && onAbort) options.signal.removeEventListener('abort', onAbort)
    }
  }

  async function apiFetchBlob(pathname, options) {
    options = options || {}
    if (!state.config) throw makeError('No connection', 'NO_CONFIG')
    var controller = new AbortController()
    var timedOut = false
    var timer = setTimeout(function () { timedOut = true; controller.abort() }, options.timeout || 120000)
    try {
      var response = await fetch(state.config.baseUrl + pathname, {
        method: 'GET',
        headers: { Authorization: 'Bearer ' + state.config.token },
        cache: 'no-store',
        signal: controller.signal,
      })
      if (response.status === 401) {
        handleUnauthorized()
        throw makeError('Paired device token expired', 'UNAUTHORIZED', { status: 401 })
      }
      if (!response.ok) {
        var data = null
        try { data = await response.json() } catch (error) {}
        throw makeError((data && data.message) || ('读取文件失败（' + response.status + '）'), (data && data.error) || ('HTTP_' + response.status), { status: response.status })
      }
      setOnline(true)
      return await response.blob()
    } catch (error) {
      if (error && (error.status || error.code === 'UNAUTHORIZED')) throw error
      if (timedOut) {
        setOnline(false)
        throw makeError('读取文件超时，请稍后重试。', 'TIMEOUT', { isNetwork: true })
      }
      setOnline(false)
      throw makeError('读取文件失败，请确认电脑仍在线。', 'NETWORK', { isNetwork: true })
    } finally {
      clearTimeout(timer)
    }
  }

  function handleUnauthorized() {
    if (!state.config) return
    closeFileViewer()
    clearUploadDrafts()
    clearApprovalState()
    var lastBase = state.config.baseUrl
    stopEvents()
    state.config = null
    state.lastServerUrl = lastBase
    saveStored(STORAGE.lastServer, lastBase)
    removeStored(STORAGE.config)
    state.collapsedWorkspaces = {}
    removeStored(STORAGE.collapsedWorkspaces)
    state.sessions = []
    state.sessionsLoaded = false
    state.sessionsError = null
    state.netKnown = false
    state.online = false
    state.chat.id = null
    state.chat.detail = null
    state.chat.pending = []
    closeSheet(false)
    if (window.history && window.history.replaceState) window.history.replaceState(null, '', window.location.pathname + window.location.search)
    showConnect({ baseUrl: lastBase })
    showToast('这台手机的配对已经失效，请重新连接。')
  }

  /* ---------------- event stream ---------------- */

  function stopEvents() {
    var sse = state.sse
    if (sse.retryTimer) { clearTimeout(sse.retryTimer); sse.retryTimer = null }
    if (sse.refreshTimer) { clearTimeout(sse.refreshTimer); sse.refreshTimer = null }
    if (sse.abort) {
      var previous = sse.abort
      sse.abort = null
      try { previous.abort() } catch (error) {}
    }
    sse.connected = false
  }

  function startEvents() {
    stopEvents()
    state.sse.attempt = 0
    connectEvents()
  }

  async function connectEvents() {
    if (!state.config) return
    if (state.sse.abort) {
      try { state.sse.abort.abort() } catch (error) {}
    }
    var config = state.config
    var controller = new AbortController()
    state.sse.abort = controller
    try {
      var response = await fetch(config.baseUrl + '/api/events', {
        method: 'GET', headers: { Authorization: 'Bearer ' + config.token }, cache: 'no-store', signal: controller.signal,
      })
      if (response.status === 401) {
        handleUnauthorized()
        return
      }
      if (!response.ok || !response.body) throw new Error('events unavailable')
      state.sse.attempt = 0
      state.sse.connected = true
      var reader = response.body.getReader()
      var decoder = new TextDecoder()
      var buffer = ''
      while (true) {
        var chunk = await reader.read()
        if (chunk.done) break
        buffer += decoder.decode(chunk.value, { stream: true })
        var boundary
        while ((boundary = buffer.indexOf('\n\n')) >= 0) {
          var raw = buffer.slice(0, boundary)
          buffer = buffer.slice(boundary + 2)
          var eventName = 'message'
          var dataLines = []
          raw.split('\n').forEach(function (line) {
            if (line.indexOf('event:') === 0) eventName = line.slice(6).trim()
            else if (line.indexOf('data:') === 0) dataLines.push(line.slice(5).trim())
          })
          if (!dataLines.length) continue
          var data = null
          try { data = JSON.parse(dataLines.join('\n')) } catch (error) {}
          if (eventName === 'hello') {
            state.sse.connected = true
            if (!state.netKnown) setOnline(true)
            if (data && data.server && typeof data.server === 'object') {
              state.config.server = Object.assign({}, state.config.server || {}, data.server)
              saveStored(STORAGE.config, state.config)
            }
            if (state.route.name === 'chat') renderPermissionChip()
            renderApprovals()
            if (supportsPermissions()) refreshApprovals()
            renderQuestions()
            if (supportsQuestions()) refreshQuestions()
            renderQuota()
            renderModelControls()
            if (state.ui.sheet === 'settings' && supportsQuota()) refreshQuota()
          } else if (eventName === 'changed' && data) {
            onServerChanged(data)
          } else if (eventName === 'approvals' && data) {
            state.approvals = Array.isArray(data.approvals) ? data.approvals : []
            state.approvalsAt = Date.now()
            renderApprovals()
          } else if (eventName === 'questions' && data) {
            state.questions = Array.isArray(data.questions) ? data.questions : []
            state.questionsAt = Date.now()
            renderQuestions()
          }
        }
      }
      throw new Error('event stream ended')
    } catch (error) {
      if (controller.signal.aborted || state.sse.abort !== controller) return
      state.sse.connected = false
      state.sse.abort = null
      if (!state.config) return
      var delay = Math.min(20000, 1300 * Math.pow(1.65, state.sse.attempt))
      state.sse.attempt = Math.min(8, state.sse.attempt + 1)
      state.sse.retryTimer = setTimeout(function () { state.sse.retryTimer = null; connectEvents() }, delay)
    }
  }

  function onServerChanged(data) {
    state.sse.connected = true
    clearTimeout(state.sse.refreshTimer)
    state.sse.refreshTimer = setTimeout(function () {
      state.sse.refreshTimer = null
      if (!state.config) return
      var changeReason = data && data.reason ? String(data.reason) : ''
      if (changeReason === 'sessions-archived' || changeReason === 'sessions-unarchiving') {
        refreshSessions({ silent: true })
      }
      if (state.route.name === 'list') {
        refreshSessions({ silent: true })
      } else if (state.route.name === 'chat' && state.chat.id) {
        var changed = Array.isArray(data && data.sessions) ? data.sessions : []
        if (!changed.length || changed.indexOf(state.chat.id) >= 0) loadChat(state.chat.id, { silent: true })
      }
    }, 160)
  }

  /* ---------------- connect ---------------- */

  function deviceName() {
    try {
      if (window.DSHPocket && typeof window.DSHPocket.getDeviceName === 'function') {
        var fromNative = String(window.DSHPocket.getDeviceName() || '').trim()
        if (fromNative) return fromNative.slice(0, 48)
      }
    } catch (error) {}
    var saved = loadStored(STORAGE.deviceName, '')
    if (saved) return String(saved).slice(0, 48)
    var ua = navigator.userAgent || ''
    var model = /Android[^;]*;\s*([^;)]+?)(?:\s+Build\/|\))/i.exec(ua)
    var name = model && model[1] ? model[1].trim() : (/iPhone|iPad|Android/i.test(ua) ? '我的手机' : '手机浏览器')
    saveStored(STORAGE.deviceName, name)
    return name
  }

  function showConnect(options) {
    options = options || {}
    state.route = { name: 'connect' }
    closeSheet(false)
    showOnly('connect')
    elements.serverUrlInput.value = options.baseUrl || state.lastServerUrl || currentBaseUrl() || ''
    elements.pairCodeInput.value = options.code ? formatCode(options.code) : ''
    elements.connectError.hidden = true
    elements.connectError.textContent = ''
    setConnectBusy(false)
    updateConnectionUi()
    updateScanButton()
  }

  function canScanPairCode() {
    return Boolean(window.DSHPocket && typeof window.DSHPocket.scanPairCode === 'function')
  }

  function updateScanButton() {
    if (!elements.scanCodeBtn) return
    elements.scanCodeBtn.hidden = !canScanPairCode()
    elements.scanCodeBtn.disabled = Boolean(state.ui.scanBusy)
  }

  function startPairingScan() {
    if (state.ui.scanBusy || !canScanPairCode()) return
    state.ui.scanBusy = true
    updateScanButton()
    Promise.resolve().then(function () {
      return window.DSHPocket.scanPairCode()
    }).then(function (value) {
      state.ui.scanBusy = false
      updateScanButton()
      if (state.route.name !== 'connect') return
      var text = typeof value === 'string' ? value.trim() : ''
      if (!text) return
      var parsed = parsePairLink(text)
      if (!parsed || !parsed.baseUrl) {
        showConnectError('没有识别到 DSH Pocket 配对二维码，请扫描电脑配对中心上的二维码。')
        return
      }
      applyPairLinkText(text)
    }).catch(function () {
      state.ui.scanBusy = false
      updateScanButton()
      if (state.route.name === 'connect') showConnectError('无法打开扫码，请允许使用相机后重试。')
    })
  }

  function setConnectBusy(busy) {
    elements.connectSubmit.disabled = busy
    elements.connectSubmit.classList.toggle('is-loading', busy)
    elements.connectSubmitText.textContent = busy ? '正在连接…' : '连接我的 DSH'
    elements.serverUrlInput.disabled = busy
    elements.pairCodeInput.disabled = busy
  }

  function showConnectError(message) {
    elements.connectError.textContent = message
    elements.connectError.hidden = false
  }

  async function attemptPair(baseUrl, code) {
    var hadConfig = Boolean(state.config)
    if (!baseUrl) { showConnectError('电脑地址格式不正确。例如 http://192.168.1.8:47821'); return false }
    var rawCode = normalizeCode(code)
    if (rawCode.length !== 8) { showConnectError('请输入电脑配对中心里的 8 位配对码。'); return false }
    elements.connectError.hidden = true
    setConnectBusy(true)
    var controller = new AbortController()
    var timer = setTimeout(function () { controller.abort() }, 16000)
    try {
      var response = await fetch(baseUrl + '/api/pair', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: rawCode, deviceName: deviceName() }),
        cache: 'no-store', signal: controller.signal,
      })
      var data = null
      try { data = await response.json() } catch (error) {}
      if (!response.ok || !data || !data.token) {
        var error = makeError((data && data.message) || '配对失败，请刷新电脑上的配对码。', (data && data.error) || 'PAIR_FAILED', { status: response.status })
        if (data && data.error) error.isPairServer = true
        throw error
      }
      var newConfig = sanitizeConfig({
        baseUrl: baseUrl, token: data.token, device: data.device, server: data.server, pairedAt: Date.now(),
      })
      if (!newConfig) throw makeError('电脑返回的数据不完整。', 'BAD_PAIR_RESPONSE')
      state.config = newConfig
      saveStored(STORAGE.config, newConfig)
      clearApprovalState()
      state.lastServerUrl = baseUrl
      saveStored(STORAGE.lastServer, baseUrl)
      state.sessions = []
      state.sessionsAt = 0
      state.sessionsLoaded = false
      state.sessionsError = null
      state.netKnown = false
      state.online = false
      removeStored(STORAGE.sessions)
      state.chat.id = null
      state.chat.detail = null
      state.chat.pending = []
      state.chat.drafts = {}
      removeStored(STORAGE.drafts)
      state.collapsedWorkspaces = {}
      removeStored(STORAGE.collapsedWorkspaces)
      state.chat.error = null
      state.chat.loading = false
      state.chat.sendBusy = false
      setConnectBusy(false)
      stopEvents()
      startEvents()
      if (window.history && window.history.replaceState) window.history.replaceState(null, '', '#/sessions')
      showToast('已连接到 ' + ((newConfig.server && newConfig.server.name) || '你的电脑'))
      await openList({ fresh: true })
      return true
    } catch (error) {
      setConnectBusy(false)
      if (error && error.name === 'AbortError') error = makeError('Request timed out', 'TIMEOUT', { isNetwork: true })
      else if (!error || (!error.isPairServer && !error.isNetwork && !error.status)) error = makeError('Network request failed', 'NETWORK', { isNetwork: true })
      if (hadConfig && state.config) {
        showToast(errorMessage(error))
        if (window.history && window.history.replaceState) window.history.replaceState(null, '', '#/sessions')
        await openList({})
      } else {
        showConnectError(errorMessage(error))
      }
      return false
    } finally {
      clearTimeout(timer)
    }
  }

  function onConnectSubmit(event) {
    event.preventDefault()
    if (elements.connectSubmit.disabled) return
    var base = normalizeBaseUrl(elements.serverUrlInput.value)
    if (!base) { showConnectError('电脑地址格式不正确。例如 http://192.168.1.8:47821'); return }
    var code = normalizeCode(elements.pairCodeInput.value)
    if (code.length !== 8) { showConnectError('请输入电脑配对中心里的 8 位配对码。'); return }
    attemptPair(base, code)
  }

  function applyPairLinkText(value) {
    var parsed = parsePairLink(value)
    if (!parsed || !parsed.baseUrl) {
      if (state.config) showToast('没有识别到配对链接。')
      else showConnectError('没有识别到配对链接，请确认复制的是电脑配对中心生成的链接。')
      return false
    }
    var hadConfig = Boolean(state.config)
    if (!parsed.code) {
      if (!hadConfig) {
        showConnect({ baseUrl: parsed.baseUrl })
        elements.pairCodeInput.focus()
        showToast('电脑地址已填入，请继续输入配对码。')
      } else {
        showToast('这个链接里没有配对码。')
      }
      return true
    }
    if (hadConfig && state.config.baseUrl === parsed.baseUrl) {
      showToast('已经连接到这台电脑了。')
      return true
    }
    showConnect({ baseUrl: parsed.baseUrl, code: formatCode(parsed.code) })
    attemptPair(parsed.baseUrl, parsed.code)
    return true
  }

  function handlePairLink(link) {
    if (!link) return
    applyPairLinkText(link)
  }

  async function importFromClipboard() {
    var text = ''
    try {
      if (window.DSHPocket && typeof window.DSHPocket.readClipboardText === 'function') {
        var nativeText = window.DSHPocket.readClipboardText()
        if (nativeText && typeof nativeText.then === 'function') nativeText = await nativeText
        text = String(nativeText || '')
      } else if (navigator.clipboard && navigator.clipboard.readText) {
        text = await navigator.clipboard.readText()
      }
    } catch (error) {}
    if (!String(text || '').trim()) {
      try { text = window.prompt('粘贴配对链接（dshpocket://… 或 http://…/m/#pair=…）', '') || '' } catch (error) { text = '' }
    }
    if (String(text || '').trim()) applyPairLinkText(text)
  }

  function handleUnauthorizedPlaceholder() {}

  /* ---------------- session list ---------------- */

  function sessionTitle(session) { return (session && session.title) || '未命名对话' }
  function sessionWorkspace(session) { return (session && (session.workspace || session.cwd)) || '' }
  function sessionPreview(session) { return (session && session.preview) || '打开查看对话' }

  function sessionWorkspaceKey(session) {
    var cwd = String(session && session.cwd || '').replace(/[\\/]+$/, '')
    if (cwd) {
      var normalized = cwd.replace(/\\/g, '/')
      return /^[A-Za-z]:\//.test(normalized) ? normalized.toLowerCase() : normalized
    }
    return 'workspace:' + (sessionWorkspace(session) || '默认工作区')
  }

  function sessionGroups(sessions) {
    var groups = []
    var byKey = {}
    sessions.forEach(function (session) {
      var key = sessionWorkspaceKey(session)
      var group = byKey[key]
      if (!group) {
        group = {
          key: key,
          name: sessionWorkspace(session) || '默认工作区',
          path: session.cwd || '',
          sessions: [],
          running: 0,
          latestAt: 0,
        }
        byKey[key] = group
        groups.push(group)
      }
      group.sessions.push(session)
      if (session.running || Number(session.subagentsRunning) > 0) group.running += 1
      var updatedAt = Number(session.updatedAt) || 0
      if (updatedAt > group.latestAt) group.latestAt = updatedAt
      if (!group.path && session.cwd) group.path = session.cwd
    })
    groups.sort(function (a, b) {
      return (b.latestAt - a.latestAt) || a.name.localeCompare(b.name)
    })
    return groups
  }

  function workspaceTone(key) {
    return Math.abs(parseInt(hashText(key), 36)) % 5
  }

  function sessionCard(session, index) {
    var title = sessionTitle(session)
    var preview = sessionPreview(session)
    var subagentsRunning = Number(session.subagentsRunning) || 0
    var active = Boolean(session.running || subagentsRunning > 0)
    var badges = ''
    if (session.running) badges += '<span class="status-badge"><i></i>运行中</span>'
    if (subagentsRunning > 0) badges += '<span class="status-badge subagent-badge"><i></i>子智能体 ' + subagentsRunning + ' 运行中</span>'
    if (session.origin === 'rewind') badges += '<span class="soft-badge">分支</span>'
    else if (session.origin === 'side') badges += '<span class="soft-badge">旁支</span>'
    return [
      '<button type="button" class="session-card' + (active ? ' is-running' : '') + '" data-session-id="' + esc(session.id) + '" aria-label="打开会话：' + esc(title) + '" style="animation-delay:' + Math.min(index * 35, 210) + 'ms">',
      '  <span class="session-body">',
      '    <span class="session-meta">',
      badges ? '      <span class="session-badges">' + badges + '</span>' : '      <span class="session-badges"></span>',
      '      <span class="session-time">' + esc(relativeTime(session.updatedAt)) + '</span>',
      '    </span>',
      '    <span class="session-title">' + esc(title) + '</span>',
      '    <span class="session-preview">' + esc(preview) + '</span>',
      '  </span>',
      '  <svg class="session-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>',
      '</button>',
    ].join('')
  }

  function workspaceGroupHtml(group, offset, filtering) {
    var collapsed = Boolean(state.collapsedWorkspaces[group.key])
    var tone = workspaceTone(group.key)
    var bodyId = 'ws-body-' + hashText(group.key)
    var matched = group.sessions.length
    var total = Number(group.total) || matched
    var narrowed = filtering && matched !== total
    var countText = narrowed ? matched + '/' + total : String(matched)
    var countLabel = narrowed ? '匹配 ' + matched + ' 个，共 ' + total + ' 个会话' : total + ' 个会话'
    var cards = group.sessions.map(function (session, index) {
      return sessionCard(session, offset + index)
    }).join('')
    return [
      '<section class="workspace-group' + (collapsed ? ' is-collapsed' : '') + '" data-workspace-key="' + esc(group.key) + '" data-tone="' + tone + '">',
      '  <button type="button" class="workspace-head" data-workspace-toggle="' + esc(group.key) + '" aria-expanded="' + (collapsed ? 'false' : 'true') + '" aria-controls="' + bodyId + '">',
      '    <span class="workspace-mark" data-tone="' + tone + '" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.4h7a2 2 0 0 1 2 2v6.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V7.5Z"/></svg></span>',
      '    <span class="workspace-headtext">',
      '      <span class="workspace-name">' + esc(group.name) + '</span>',
      group.path ? '      <span class="workspace-path" title="' + esc(group.path) + '">' + esc(group.path) + '</span>' : '',
      '    </span>',
      '    <span class="workspace-meta">',
      group.running ? '      <span class="workspace-running"><i></i>' + group.running + ' 运行中</span>' : '',
      '      <span class="workspace-count" aria-label="' + esc(countLabel) + '">' + esc(countText) + '</span>',
      '      <svg class="workspace-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>',
      '    </span>',
      '  </button>',
      '  <div class="workspace-sessions" id="' + bodyId + '"' + (collapsed ? ' hidden' : '') + '>' + cards + '</div>',
      '</section>',
    ].join('')
  }

  function resetWorkspaceCollapse() {
    if (!Object.keys(state.collapsedWorkspaces).length) return
    state.collapsedWorkspaces = {}
    saveStored(STORAGE.collapsedWorkspaces, {})
  }

  function skeletonCards(count) {
    var html = ''
    for (var i = 0; i < count; i += 1) {
      html += [
        '<div class="skeleton-card" aria-hidden="true">',
        '  <div class="skeleton skeleton-tile"></div>',
        '  <div class="skeleton-lines"><div class="skeleton s1"></div><div class="skeleton s2"></div><div class="skeleton s3"></div><div class="skeleton s4"></div></div>',
        '</div>',
      ].join('')
    }
    return html
  }

  function listEmptyHtml(kind, message) {
    if (kind === 'error') {
      return [
        '<div class="list-empty">',
        '  <img class="empty-art" src="icon.svg" alt="" style="opacity:.5;border-radius:22px">',
        '  <strong>暂时读不到会话</strong>',
        '  <p>' + esc(message || '请确认电脑仍在线且 DSH 在运行；走公网时请检查 FRP 与 HTTPS 域名。') + '</p>',
        '  <button type="button" class="empty-action" data-list-action="retry">再试一次</button>',
        '</div>',
      ].join('')
    }
    if (kind === 'filter') {
      return [
        '<div class="list-empty">',
        '  <img class="empty-art" src="icon.svg" alt="" style="opacity:.5;border-radius:22px">',
        '  <strong>没有符合条件的会话</strong>',
        '  <p>换个关键词，或者清除筛选看看全部会话。</p>',
        '  <button type="button" class="empty-action is-ghost" data-list-action="clear">清除筛选</button>',
        '</div>',
      ].join('')
    }
    return [
      '<div class="list-empty">',
      '  <img class="empty-art" src="icon.svg" alt="" style="opacity:.85;border-radius:24px">',
      '  <strong>这里还没有会话</strong>',
      '  <p>在电脑上开始一个对话，或者直接从手机新建，然后给 DSH 发第一条消息。</p>',
      '  <button type="button" class="empty-action" data-list-action="new">开始第一个对话</button>',
      '</div>',
    ].join('')
  }

  function renderList() {
    if (!elements.sessionList) return
    var all = state.sessions || []
    var running = all.filter(function (session) { return session.running || Number(session.subagentsRunning) > 0 }).length
    var allGroups = sessionGroups(all)
    var totalsByWorkspace = {}
    allGroups.forEach(function (group) { totalsByWorkspace[group.key] = group.sessions.length })
    elements.countAll.textContent = String(all.length)
    elements.countRunning.textContent = String(running)
    elements.listKicker.textContent = '连接至 ' + ((state.config && state.config.server && state.config.server.name) || '我的电脑')
    elements.runSummary.classList.toggle('has-running', running > 0)
    var summarySpan = elements.runSummary.querySelector('span')
    var groupSummary = '<b>' + allGroups.length + '</b> 个工作区 · ' + all.length + ' 个会话'
    summarySpan.innerHTML = running > 0
      ? '<b>' + running + '</b> 个正在运行 · ' + groupSummary
      : groupSummary + ' · 一切安静'
    var chips = elements.filterRow.querySelectorAll('.filter-chip')
    for (var c = 0; c < chips.length; c += 1) {
      var active = chips[c].dataset.filter === state.filter
      chips[c].classList.toggle('is-active', active)
      chips[c].setAttribute('aria-selected', active ? 'true' : 'false')
    }
    elements.clearSearchBtn.hidden = !state.query
    var query = state.query.trim().toLowerCase()
    var filtered = all.filter(function (session) {
      if (state.filter === 'running' && !session.running && !(Number(session.subagentsRunning) > 0)) return false
      if (!query) return true
      return [session.title, session.preview, session.workspace, session.cwd].some(function (part) {
        return String(part || '').toLowerCase().indexOf(query) >= 0
      })
    })
    var scrollTop = elements.listScroll ? elements.listScroll.scrollTop : 0
    var html = ''
    if (!all.length && !state.sessionsLoaded && !state.sessionsError) {
      html = skeletonCards(4)
    } else if (state.sessionsError && !all.length) {
      html = listEmptyHtml('error', errorMessage(state.sessionsError))
    } else if (!all.length) {
      html = listEmptyHtml('empty')
    } else if (!filtered.length) {
      html = listEmptyHtml('filter')
    } else {
      var filtering = Boolean(query) || state.filter === 'running'
      var groups = sessionGroups(filtered)
      var offset = 0
      html = groups.map(function (group) {
        group.total = totalsByWorkspace[group.key] || group.sessions.length
        var output = workspaceGroupHtml(group, offset, filtering)
        offset += group.sessions.length
        return output
      }).join('')
    }
    elements.sessionList.innerHTML = html
    if (elements.listScroll) elements.listScroll.scrollTop = scrollTop
  }

  async function openList(options) {
    options = options || {}
    if (state.file.open) closeFileViewer()
    clearUploadDrafts()
    state.route = { name: 'list' }
    state.chat.id = null
    state.chat.detail = null
    state.chat.error = null
    state.chat.pending = []
    state.chat.signature = ''
    state.chat.loading = false
    state.chat.detailLoading = false
    state.chat.olderLoading = false
    state.chat.sendBusy = false
    state.chat.awaitingSendSince = 0
    closeSheet(false)
    showOnly('list')
    renderList()
    renderApprovals()
    renderQuestions()
    updateConnectionUi()
    var fresh = Boolean(options.fresh)
    if (supportsPermissions()) refreshApprovals()
    if (supportsQuestions()) refreshQuestions()
    if (fresh || !state.sessionsLoaded) await refreshSessions({ silent: state.sessions.length > 0 })
    else if (Date.now() - state.sessionsAt > 12000) refreshSessions({ silent: true })
  }

  function refreshSessions(options) {
    options = options || {}
    if (!state.config) return Promise.resolve()
    if (state.sessionsFetchPromise) return state.sessionsFetchPromise
    var promise = (async function () {
      try {
        var result = await apiFetch('/api/sessions', { timeout: 28000 })
        if (!state.config) return
        state.sessions = Array.isArray(result.sessions) ? result.sessions : []
        state.sessionsAt = Date.now()
        state.sessionsLoaded = true
        state.sessionsError = null
        saveStored(STORAGE.sessions, { sessions: state.sessions, savedAt: state.sessionsAt })
        if (state.route.name === 'list') {
          renderList()
        } else if (state.route.name === 'chat') {
          renderChatHeader()
        }
      } catch (error) {
        if (error && error.code === 'UNAUTHORIZED') return
        state.sessionsError = error
        state.sessionsLoaded = true
        if (state.route.name === 'list') renderList()
        if (state.route.name === 'chat') renderChatHeader()
        updateConnectionUi()
      } finally {
        state.sessionsFetchPromise = null
        elements.refreshListBtn.classList.remove('is-spinning')
      }
    })()
    state.sessionsFetchPromise = promise
    return promise
  }

  async function manualRefreshList() {
    if (!state.config) return
    elements.refreshListBtn.classList.add('is-spinning')
    await refreshSessions({ silent: true })
    elements.refreshListBtn.classList.remove('is-spinning')
    if (state.sessionsError && state.config) showToast(errorMessage(state.sessionsError))
  }

  /* ---------------- new session & settings sheets ---------------- */

  function openSheet(name) {
    state.ui.sheet = name
    elements.sheetBackdrop.hidden = !name
    elements.newSheet.hidden = name !== 'new'
    elements.settingsSheet.hidden = name !== 'settings'
    elements.permissionSheet.hidden = name !== 'permission'
    elements.modelSheet.hidden = name !== 'model'
    elements.effortSheet.hidden = name !== 'effort'
    if (name === 'new') prepareNewSheet()
    if (name === 'settings') prepareSettingsSheet()
    if (name === 'permission') preparePermissionSheet()
    if (name === 'model') prepareModelSheet()
    if (name === 'effort') prepareEffortSheet()
  }

  function closeSheet(clearState) {
    if (clearState === undefined) clearState = true
    state.ui.sheet = null
    elements.sheetBackdrop.hidden = true
    elements.newSheet.hidden = true
    elements.settingsSheet.hidden = true
    elements.permissionSheet.hidden = true
    elements.modelSheet.hidden = true
    elements.effortSheet.hidden = true
    state.permissions.pendingPreset = null
    state.models.selectError = null
    state.models.pending = null
    if (clearState) state.ui.newBusy = false
  }

  function prepareNewSheet() {
    var seen = {}
    var projects = []
    state.sessions.forEach(function (session) {
      var cwd = session.cwd || ''
      if (!cwd || seen[cwd]) return
      seen[cwd] = true
      projects.push({ cwd: cwd, name: session.workspace || cwd.split(/[\\/]/).filter(Boolean).pop() || cwd })
    })
    projects = projects.slice(0, 8)
    state.ui.projects = projects
    if (state.ui.newCwd && !projects.some(function (item) { return item.cwd === state.ui.newCwd })) state.ui.newCwd = ''
    renderProjects()
  }

  function renderProjects() {
    var options = [{ cwd: '', name: 'DSH 默认工作目录', sub: '使用 DSH 当前的默认设置' }].concat(state.ui.projects.map(function (project) {
      return { cwd: project.cwd, name: project.name, sub: project.cwd }
    }))
    var html = options.map(function (item) {
      var selected = state.ui.newCwd === item.cwd
      return [
        '<button type="button" class="project-option' + (selected ? ' is-selected' : '') + '" role="radio" aria-checked="' + (selected ? 'true' : 'false') + '" data-cwd="' + esc(item.cwd) + '">',
        '  <span class="project-icon">' + esc(Array.from(item.name.replace(/^[\\/]+/, '').trim() || 'D')[0].toUpperCase()) + '</span>',
        '  <span class="project-copy"><strong>' + esc(item.name) + '</strong><code>' + esc(item.sub) + '</code></span>',
        '  <span class="project-check"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg></span>',
        '</button>',
      ].join('')
    }).join('')
    elements.newProjectList.innerHTML = html
    var selectedProject = state.ui.projects.filter(function (project) { return project.cwd === state.ui.newCwd })[0]
    elements.newProjectNote.textContent = selectedProject
      ? '新会话将在 “' + selectedProject.name + '” 中创建，并继承 DSH 的默认模型设置。'
      : '会话会在 DSH 的默认工作目录中创建。'
    elements.newCreateBtn.disabled = state.ui.newBusy
    elements.newCreateBtn.textContent = state.ui.newBusy ? '正在创建…' : '创建并开始'
  }

  /* ---------------- model & reasoning selection ---------------- */

  function supportsModels() {
    return Boolean(state.config && bridgeSupports(1, 2, 3))
  }

  function selectedModelForChat() {
    var detail = state.chat.detail
    var session = detail && detail.session
    var projected = session && session.modelSelection
    var candidate = projected && (projected.next || projected.lastUsed)
    if (!candidate) {
      var cached = cachedSession(state.chat.id)
      var cachedSelection = cached && cached.modelSelection
      if (cachedSelection) candidate = cachedSelection.next || cachedSelection.lastUsed
    }
    var catalog = state.models.data
    if (!candidate && catalog && catalog.default) candidate = catalog.default
    var group = null
    var model = null
    if (candidate && catalog && Array.isArray(catalog.groups)) {
      catalog.groups.some(function (item) {
        if (!item || item.id !== candidate.provider || !Array.isArray(item.models)) return false
        var found = item.models.find(function (entry) { return entry && entry.id === candidate.model })
        if (found) { group = item; model = found; return true }
        return false
      })
    }
    var reasoning = model && model.reasoning && Array.isArray(model.reasoning.efforts) ? model.reasoning : null
    var efforts = reasoning ? reasoning.efforts : []
    var effortId = candidate && candidate.reasoningEffort ? candidate.reasoningEffort : (reasoning && reasoning.defaultEffort ? reasoning.defaultEffort : '')
    var effort = efforts.find(function (entry) { return entry && entry.id === effortId })
    return {
      selection: candidate || null,
      group: group,
      model: model,
      routable: Boolean(model),
      reasoning: reasoning,
      efforts: efforts,
      effortId: effortId,
      effortName: effort ? (effort.name || effort.id) : (effortId || '默认'),
    }
  }

  function renderModelControls() {
    if (!elements.composerModelRow) return
    var supported = supportsModels() && Boolean(state.chat.id)
    elements.composerModelRow.hidden = !supported
    elements.modelChip.hidden = !supported
    if (!supported) {
      elements.effortChip.hidden = true
      return
    }
    var m = state.models
    var info = selectedModelForChat()
    var showEffort = info.routable && Boolean(info.model) && Boolean(info.model.reasoning) && info.efforts.length > 0
    elements.modelChipText.textContent = info.routable ? info.model.name : '选择模型'
    elements.modelChip.setAttribute('aria-label', info.routable ? '当前模型：' + info.model.name + '，点按切换' : '选择当前会话的模型')
    elements.modelChip.disabled = Boolean(m.busy)
    elements.effortChip.hidden = !showEffort
    if (showEffort) {
      elements.effortChipText.textContent = '推理 · ' + (info.effortId ? info.effortName : '默认')
      elements.effortChip.setAttribute('aria-label', '当前推理等级：' + (info.effortId ? info.effortName : '默认') + '，点按切换')
      elements.effortChip.disabled = Boolean(m.busy)
    }
    if (!m.data && !m.loading && !m.error && !m.fetchPromise && !m.busy) loadModelCatalog()
  }

  function loadModelCatalog() {
    var m = state.models
    if (!supportsModels()) {
      m.loading = false
      renderModelControls()
      if (state.ui.sheet === 'model') renderModelSheet()
      return Promise.resolve()
    }
    if (m.fetchPromise) return m.fetchPromise
    m.loading = true
    m.error = null
    renderModelControls()
    if (state.ui.sheet === 'model') renderModelSheet()
    var promise = apiFetch('/api/models', { timeout: 40000 }).then(function (result) {
      m.loading = false
      m.data = result && result.catalog && Array.isArray(result.catalog.groups) ? result.catalog : { default: null, groups: [], failures: [] }
      m.error = null
      renderModelControls()
      if (state.ui.sheet === 'model') renderModelSheet()
      if (state.ui.sheet === 'effort') renderEffortSheet()
    }).catch(function (error) {
      m.loading = false
      if (!error || error.code !== 'UNAUTHORIZED') m.error = error
      renderModelControls()
      if (state.ui.sheet === 'model') renderModelSheet()
    })
    m.fetchPromise = promise
    promise.finally(function () {
      if (m.fetchPromise === promise) m.fetchPromise = null
    })
    return promise
  }

  function modelOptionHtml(active) {
    return '<span class="model-option-mark" aria-hidden="true">' + (active ? '<svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>' : '') + '</span>'
  }

  function renderModelSheet() {
    if (!elements.modelOptions) return
    var m = state.models
    var info = selectedModelForChat()
    var html = ''
    if (m.selectError) html += '<p class="model-error" role="alert">' + esc(errorMessage(m.selectError)) + '</p>'
    if (m.loading && !m.data) {
      elements.modelOptions.innerHTML = html + '<p class="model-loading">正在读取模型列表…</p>'
      return
    }
    if (m.error && !m.data) {
      elements.modelOptions.innerHTML = html + '<p class="model-error" role="alert">' + esc(errorMessage(m.error)) + '</p><div class="model-retry-wrap"><button type="button" class="empty-action" data-model-action="retry">再试一次</button></div>'
      return
    }
    if (!m.data) {
      elements.modelOptions.innerHTML = html + '<p class="model-loading">正在读取模型列表…</p>'
      return
    }
    var groups = Array.isArray(m.data.groups) ? m.data.groups : []
    if (!groups.length) {
      html += '<p class="model-loading">DSH 当前没有可用的模型。</p>'
    } else {
      groups.forEach(function (group) {
        if (!group || !Array.isArray(group.models) || !group.models.length) return
        html += '<div class="model-group" role="group" aria-label="' + esc(group.name) + '"><div class="model-group-name">' + esc(group.name) + '</div>'
        group.models.forEach(function (model) {
          var active = Boolean(info.selection && info.selection.provider === group.id && info.selection.model === model.id)
          html += '<button type="button" class="model-option' + (active ? ' is-active' : '') + '" role="radio" aria-checked="' + (active ? 'true' : 'false') + '" data-model-provider="' + esc(group.id) + '" data-model-id="' + esc(model.id) + '"' + (m.busy ? ' disabled' : '') + '>'
          html += modelOptionHtml(active)
          html += '<span class="model-option-copy"><strong>' + esc(model.name) + '</strong>' + (model.description ? '<span>' + esc(model.description) + '</span>' : '') + '</span>'
          html += '</button>'
        })
        html += '</div>'
      })
    }
    if (Array.isArray(m.data.failures) && m.data.failures.length) {
      html += '<p class="model-failure">部分提供方暂时不可用：' + esc(m.data.failures.map(function (item) { return item.name || item.id }).join('、')) + '</p>'
    }
    elements.modelOptions.innerHTML = html
  }

  function renderEffortSheet() {
    if (!elements.effortOptions) return
    var m = state.models
    var info = selectedModelForChat()
    elements.effortSheetSubtitle.textContent = info.routable ? '当前模型：' + info.model.name + ' · 选择推理强度。' : '请先选择模型。'
    var html = ''
    if (m.selectError) html += '<p class="model-error" role="alert">' + esc(errorMessage(m.selectError)) + '</p>'
    if (!info.routable || !info.efforts.length) {
      elements.effortOptions.innerHTML = html + '<p class="model-loading">当前模型没有提供可选的推理等级。</p>'
      return
    }
    info.efforts.forEach(function (effort) {
      var active = effort.id === info.effortId
      html += '<button type="button" class="effort-option' + (active ? ' is-active' : '') + '" role="radio" aria-checked="' + (active ? 'true' : 'false') + '" data-effort-id="' + esc(effort.id) + '"' + (m.busy ? ' disabled' : '') + '>'
      html += modelOptionHtml(active)
      html += '<span class="effort-option-copy"><strong>' + esc(effort.name || effort.id) + '</strong>' + (effort.description ? '<span>' + esc(effort.description) + '</span>' : '') + '</span>'
      html += '</button>'
    })
    elements.effortOptions.innerHTML = html
  }

  function prepareModelSheet() {
    state.models.selectError = null
    state.models.pending = null
    renderModelSheet()
    loadModelCatalog()
  }

  function prepareEffortSheet() {
    state.models.selectError = null
    renderEffortSheet()
  }

  function openModelSheet() {
    if (!state.config || !state.chat.id) return
    if (!supportsModels()) {
      showToast('电脑端 DSH 需要重启并更新到 v1.2.12 后才能切换模型。')
      return
    }
    openSheet('model')
  }

  function openEffortSheet() {
    if (!state.config || !state.chat.id) return
    if (!supportsModels()) {
      showToast('电脑端 DSH 需要重启并更新到 v1.2.12 后才能切换推理等级。')
      return
    }
    var info = selectedModelForChat()
    if (!info.routable || !info.efforts.length) {
      showToast('当前模型没有可选的推理等级。')
      return
    }
    openSheet('effort')
  }

  function chooseModel(provider, model) {
    if (state.models.busy || !provider || !model || !state.config || !state.chat.id) return
    setModelSelection(provider, model, undefined)
  }

  function chooseEffort(effortId) {
    if (state.models.busy || !effortId || !state.config || !state.chat.id) return
    var info = selectedModelForChat()
    if (!info.routable || !info.selection) return
    if (info.effortId === effortId) {
      closeSheet()
      return
    }
    setModelSelection(info.selection.provider, info.selection.model, effortId)
  }

  function setModelSelection(provider, model, effortId) {
    var m = state.models
    if (m.busy || !state.config || !state.chat.id) return
    var sid = state.chat.id
    m.busy = true
    m.selectError = null
    m.pending = { provider: provider, model: model, reasoningEffort: effortId }
    renderModelControls()
    if (state.ui.sheet === 'model') renderModelSheet()
    if (state.ui.sheet === 'effort') renderEffortSheet()
    var body = { provider: provider, model: model }
    if (typeof effortId === 'string' && effortId) body.reasoningEffort = effortId
    apiFetch('/api/sessions/' + encodeURIComponent(sid) + '/model', { method: 'POST', body: body, timeout: 40000 }).then(function (result) {
      m.busy = false
      m.pending = null
      m.selectError = null
      var selected = result && result.selected ? result.selected : { provider: provider, model: model }
      if (typeof effortId === 'string' && effortId) selected.reasoningEffort = effortId
      if (state.chat.id === sid && state.chat.detail && state.chat.detail.session) {
        var previous = state.chat.detail.session.modelSelection || { lastUsed: null, next: null }
        state.chat.detail.session.modelSelection = { lastUsed: previous.lastUsed || null, next: selected }
      }
      var cached = cachedSession(sid)
      if (cached) {
        var cachedPrevious = cached.modelSelection || { lastUsed: null, next: null }
        cached.modelSelection = { lastUsed: cachedPrevious.lastUsed || null, next: selected }
      }
      if (state.ui.sheet === 'model' || state.ui.sheet === 'effort') closeSheet()
      renderModelControls()
      renderChatHeader()
      var info = selectedModelForChat()
      showToast(effortId ? '推理等级已切换为 ' + info.effortName : '已切换到 ' + (info.model ? info.model.name : model))
      refreshSessions({ silent: true })
      if (state.chat.id === sid) loadChat(sid, { silent: true })
    }).catch(function (error) {
      m.busy = false
      m.pending = null
      if (!error || error.code !== 'UNAUTHORIZED') m.selectError = error
      renderModelControls()
      if (state.ui.sheet === 'model') renderModelSheet()
      if (state.ui.sheet === 'effort') renderEffortSheet()
    })
  }

  /* ---------------- account quota ---------------- */

  function supportsQuota() {
    return Boolean(state.config && bridgeSupports(1, 2, 2))
  }

  function formatQuotaAmount(amount, currency) {
    var code = String(currency || '').toUpperCase()
    var symbol = code === 'CNY' ? '¥' : code === 'USD' ? '$' : (code ? code + ' ' : '')
    var value = Number(amount)
    if (!Number.isFinite(value)) return symbol + String(amount == null ? '' : amount)
    if (value === 0) return symbol + '0.00'
    if (value < 0) {
      var abs = Math.abs(value)
      if (abs < 0.01) return '-' + symbol + '0.01'
      return '-' + symbol + (Math.floor(abs * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    }
    if (value < 0.01) return '<' + symbol + '0.01'
    var rounded = Math.floor(value * 100) / 100
    return symbol + rounded.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  }

  function formatQuotaWallets(wallets) {
    if (!Array.isArray(wallets) || !wallets.length) return '—'
    return wallets.map(function (wallet) {
      return formatQuotaAmount(wallet.balance, wallet.currency)
    }).join(' · ')
  }

  function setQuotaLink(element, url) {
    if (!element) return false
    if (typeof url === 'string' && /^https?:\/\//i.test(url) && url.length <= 2048) {
      element.href = url
      element.hidden = false
      return true
    }
    element.removeAttribute('href')
    element.hidden = true
    return false
  }

  function renderQuota() {
    if (!elements.quotaCard) return
    var q = state.quota
    var supported = supportsQuota()
    elements.quotaCard.classList.toggle('is-unavailable', !supported)
    elements.quotaCard.setAttribute('aria-busy', supported && q.loading ? 'true' : 'false')
    elements.quotaRefreshBtn.hidden = !supported
    elements.quotaRefreshBtn.disabled = !supported || q.loading
    elements.quotaRefreshBtn.classList.toggle('is-spinning', supported && q.loading)
    elements.quotaBalance.textContent = '—'
    elements.quotaBonus.textContent = '—'
    elements.quotaActions.hidden = true
    elements.quotaUsageLink.removeAttribute('href')
    elements.quotaUsageLink.hidden = true
    elements.quotaTopUpLink.removeAttribute('href')
    elements.quotaTopUpLink.hidden = true
    if (!supported) {
      elements.quotaAccountName.textContent = '额度'
      elements.quotaAccountMeta.textContent = '需要重启并更新 DSH'
      elements.quotaNote.textContent = '电脑端 DSH 需要完全退出并重新打开到 v1.2.12 后才能读取账号额度。'
      return
    }
    if (!q.data) {
      if (q.loading) {
        elements.quotaAccountName.textContent = '正在读取额度…'
        elements.quotaAccountMeta.textContent = '通过 DSH 账号服务查询'
        elements.quotaNote.textContent = '正在向 DeepSeek 账号服务查询当前余额。'
      } else if (q.error) {
        elements.quotaAccountName.textContent = '额度暂时不可用'
        elements.quotaAccountMeta.textContent = '读取失败'
        elements.quotaNote.textContent = '读取额度失败：' + errorMessage(q.error) + '。可以点右上角刷新重试。'
      } else {
        elements.quotaAccountName.textContent = '正在读取额度…'
        elements.quotaAccountMeta.textContent = '通过 DSH 账号服务查询'
        elements.quotaNote.textContent = '余额由 DSH 从 DeepSeek 账号服务读取。'
      }
      return
    }
    var data = q.data
    if (!data.signedIn) {
      elements.quotaAccountName.textContent = '未登录 DeepSeek 账号'
      elements.quotaAccountMeta.textContent = 'DSH 当前未保存 DeepSeek 账号登录'
      elements.quotaNote.textContent = '请在电脑上的 DSH 账号与余额中登录后再回来刷新。若正在使用 API Key，可在 DeepSeek 开放平台查看用量。'
      return
    }
    var profile = data.profile || {}
    elements.quotaAccountName.textContent = profile.name || '已登录 DeepSeek'
    elements.quotaAccountMeta.textContent = profile.contact || 'DeepSeek 账号'
    if (data.balanceStatus === 'ready') {
      elements.quotaBalance.textContent = formatQuotaWallets(data.purchased)
      elements.quotaBonus.textContent = formatQuotaWallets(data.bonus)
      var updated = timeOnly(data.fetchedAt)
      elements.quotaNote.textContent = updated ? '更新于 ' + updated : '余额来自 DSH 账号服务'
      if (q.error) elements.quotaNote.textContent += ' · 刷新失败，显示上次结果'
    } else {
      elements.quotaNote.textContent = '余额暂时读取失败，请点右上角刷新重试。' + (q.error ? ' ' + errorMessage(q.error) : '')
    }
    var links = data.links || {}
    var hasUsage = setQuotaLink(elements.quotaUsageLink, links.usageUrl)
    var hasTopUp = setQuotaLink(elements.quotaTopUpLink, links.topUpUrl)
    elements.quotaActions.hidden = !(hasUsage || hasTopUp)
  }

  function refreshQuota() {
    if (!state.config) return Promise.resolve()
    var q = state.quota
    if (!supportsQuota()) {
      q.loading = false
      renderQuota()
      return Promise.resolve()
    }
    if (q.fetchPromise) return q.fetchPromise
    q.loading = true
    q.error = null
    renderQuota()
    var promise = apiFetch('/api/account/quota', { timeout: 45000 }).then(function (result) {
      q.loading = false
      q.data = result || null
      q.loadedAt = Date.now()
      q.error = null
      renderQuota()
    }).catch(function (error) {
      q.loading = false
      if (!error || error.code !== 'UNAUTHORIZED') q.error = error
      renderQuota()
    })
    q.fetchPromise = promise
    promise.finally(function () {
      if (q.fetchPromise === promise) q.fetchPromise = null
    })
    return promise
  }

  function prepareSettingsSheet() {
    var config = state.config
    if (!config) return
    elements.settingsServerName.textContent = (config.server && config.server.name) || '我的电脑'
    elements.settingsDeviceName.textContent = '此手机 · ' + ((config.device && config.device.name) || '已配对')
    elements.settingsUrl.textContent = config.baseUrl.replace(/^https?:\/\//, '')
    elements.settingsBridgeVersion.textContent = 'v' + ((config.server && config.server.bridgeVersion) || '1.2.12')
    elements.settingsDshVersion.textContent = 'v' + ((config.server && config.server.dshVersion) || '—')
    elements.settingsDeviceId.textContent = (config.device && config.device.name) || '已配对'
    updateThemeControl()
    updateConnectionUi()
    refreshQuota()
  }

  async function createNewSession() {
    if (state.ui.newBusy || !state.config) return
    state.ui.newBusy = true
    renderProjects()
    try {
      var body = state.ui.newCwd ? { cwd: state.ui.newCwd } : {}
      var result = await apiFetch('/api/sessions', { method: 'POST', body: body, timeout: 24000 })
      state.ui.newBusy = false
      if (!result || !result.sessionId) throw makeError('电脑没有返回新会话的标识。', 'BAD_CREATE_RESPONSE')
      closeSheet(false)
      state.ui.newCwd = ''
      showToast('新对话已就绪，发条消息开始吧。')
      if (window.history && window.history.pushState) window.history.pushState({ dshpocket: true }, '', '#/session/' + encodeURIComponent(result.sessionId))
      state.chat.fromList = true
      openChat(result.sessionId, { fromHistory: true })
      refreshSessions({ silent: true })
    } catch (error) {
      state.ui.newBusy = false
      renderProjects()
      if (error && error.code !== 'UNAUTHORIZED') showToast(errorMessage(error))
    }
  }

  function disconnectPhone() {
    if (!state.config) return
    var name = (state.config.server && state.config.server.name) || '这台电脑'
    if (!window.confirm('在这台手机上断开与 “' + name + '” 的连接吗？\n之后需要重新配对才能继续使用。')) return
    closeFileViewer()
    clearUploadDrafts()
    clearApprovalState()
    var lastBase = state.config.baseUrl
    stopEvents()
    state.config = null
    state.lastServerUrl = lastBase
    saveStored(STORAGE.lastServer, lastBase)
    removeStored(STORAGE.config)
    removeStored(STORAGE.sessions)
    state.collapsedWorkspaces = {}
    removeStored(STORAGE.collapsedWorkspaces)
    state.sessions = []
    state.sessionsLoaded = false
    state.sessionsError = null
    state.chat.id = null
    state.chat.detail = null
    state.chat.pending = []
    state.chat.drafts = {}
    removeStored(STORAGE.drafts)
    state.netKnown = false
    state.online = false
    closeSheet(false)
    if (window.history && window.history.replaceState) window.history.replaceState(null, '', window.location.pathname + window.location.search)
    showConnect({ baseUrl: lastBase })
    showToast('已在这台手机上断开连接。')
  }

  /* ---------------- chat ---------------- */

  function cachedSession(id) {
    return state.sessions.filter(function (session) { return session.id === id })[0] || null
  }

  function openChat(id, options) {
    options = options || {}
    if (!state.config || !id) return
    if (state.file.open) closeFileViewer()
    clearUploadDrafts()
    var fromHistory = Boolean(options.fromHistory)
    if (options.pushHistory && window.history && window.history.pushState) {
      window.history.pushState({ dshpocket: true }, '', '#/session/' + encodeURIComponent(id))
      state.chat.fromList = true
    } else if (options.replaceHistory && window.history && window.history.replaceState) {
      window.history.replaceState(null, '', '#/session/' + encodeURIComponent(id))
      state.chat.fromList = false
    } else if (fromHistory) {
      state.chat.fromList = true
    } else if (window.history && window.history.replaceState) {
      window.history.replaceState(null, '', '#/session/' + encodeURIComponent(id))
      state.chat.fromList = false
    }
    state.route = { name: 'chat', sessionId: id }
    state.chat.id = id
    state.chat.detail = null
    state.chat.error = null
    state.chat.loading = true
    state.chat.detailLoading = false
    state.chat.olderLoading = false
    state.chat.signature = ''
    state.chat.pending = []
    state.chat.sendMode = 'queue'
    state.chat.sendBusy = false
    state.chat.awaitingSendSince = 0
    state.chat.lastFetch = 0
    state.chat.lastPendingLen = 0
    closeSheet(false)
    var draft = state.chat.drafts[id] || ''
    elements.composerInput.value = draft
    autosizeInput()
    showOnly('chat')
    renderChatHeader()
    renderApprovals()
    renderQuestions()
    if (supportsPermissions()) refreshApprovals()
    if (supportsQuestions()) refreshQuestions()
    elements.chatInner.innerHTML = skeletonMessages()
    updateComposer()
    updateConnectionUi()
    elements.chatScroll.scrollTop = 0
    loadChat(id, { initial: true })
  }

  function chatBack() {
    if (state.route.name !== 'chat') return
    if (state.chat.fromList) {
      if (window.history) window.history.back()
      setTimeout(function () {
        if (state.route.name === 'chat') {
          if (window.history && window.history.replaceState) window.history.replaceState(null, '', '#/sessions')
          openList({})
        }
      }, 350)
    } else {
      if (window.history && window.history.replaceState) window.history.replaceState(null, '', '#/sessions')
      openList({})
    }
  }

  /* ---------------- permission presets + approvals ---------------- */

  var PERMISSION_PRESET_LABELS = {
    'read-only': '仅可查看',
    'workspace-write': '工作区内修改',
    'danger-full-access': '完全权限',
    'auto': '自动审查',
  }
  var PERMISSION_PRESET_DESCRIPTIONS = {
    'read-only': '只读查看；不能修改文件，也不能执行需要写权限的命令。',
    'workspace-write': '可以修改工作区内的文件；需要更高权限的操作会请求你的审批。',
    'danger-full-access': '减少确认步骤，可以直接执行敏感操作、修改文件或运行外部命令。只应在信任当前任务时使用。',
    'auto': '无沙箱运行；每次工具调用前由同一模型实验性审查，仍属实验性并会消耗额外 token。',
  }
  var PERMISSION_CONFIRM_COPY = {
    'danger-full-access': {
      title: '确认启用完全权限？',
      description: '启用完全权限后，智能体将减少确认步骤，并且可以直接执行更多操作，包括敏感操作、文件修改或外部命令。仅建议在你信任当前任务时使用。',
      acknowledge: '我已了解风险，并愿意继续',
      enable: '启用完全权限',
    },
    'auto': {
      title: '确认启用自动审查（实验）？',
      description: '自动审查不使用沙箱。每次原生工具调用前，都会由与当前 agent 相同的模型进行审查；审查拒绝的调用由你批准或拒绝。此功能仍属实验性，可能误放行或误拒绝，并会消耗额外 token。',
      acknowledge: '我已了解这些风险，并愿意继续',
      enable: '启用自动审查',
    },
  }

  function bridgeVersionParts(value) {
    var match = /^(\d+)\.(\d+)\.(\d+)/.exec(String(value || ''))
    return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null
  }

  function bridgeSupports(major, minor, patch) {
    var version = bridgeVersionParts(state.config && state.config.server && state.config.server.bridgeVersion)
    if (!version) return false
    if (version[0] !== major) return version[0] > major
    if (version[1] !== minor) return version[1] > minor
    return version[2] >= patch
  }

  function supportsPermissions() {
    return Boolean(state.config && bridgeSupports(1, 2, 0))
  }

  function permissionLabel(value) {
    return PERMISSION_PRESET_LABELS[value] || value || '权限模式'
  }

  function permissionOptionLabel(option) {
    if (!option) return '权限模式'
    return PERMISSION_PRESET_LABELS[option.value] || option.name || option.value || '权限模式'
  }

  function permissionDescription(option) {
    if (!option) return ''
    return PERMISSION_PRESET_DESCRIPTIONS[option.value] || option.description || '由 DSH 配置的权限模式。'
  }

  function requiresPermissionConfirmation(value) {
    return value === 'danger-full-access' || value === 'auto'
  }

  function currentPermissionForChat() {
    var detail = state.chat.detail
    if (detail && detail.session && typeof detail.session.permission === 'string' && detail.session.permission) return detail.session.permission
    var cached = cachedSession(state.chat.id)
    return cached && typeof cached.permission === 'string' ? cached.permission : ''
  }

  function renderPermissionChip() {
    if (!elements.permissionChip) return
    var supported = supportsPermissions() && Boolean(state.chat.id)
    elements.permissionChip.hidden = !supported
    if (!supported) return
    var current = currentPermissionForChat()
    elements.permissionChipText.textContent = current ? permissionLabel(current) : '设置权限'
    elements.permissionChip.setAttribute('aria-label', current ? '当前会话权限：' + permissionLabel(current) + '，点按调整' : '调整当前会话权限')
    elements.permissionChip.dataset.permission = current
  }

  function renderPermissionSheet() {
    if (!elements.permissionOptions) return
    var p = state.permissions
    var confirming = Boolean(p.pendingPreset)
    elements.permissionOptions.hidden = confirming
    elements.permissionConfirm.hidden = !confirming
    elements.permissionSheetNote.hidden = confirming
    if (confirming) {
      var copy = PERMISSION_CONFIRM_COPY[p.pendingPreset] || {
        title: '确认启用这个权限模式？', description: '这个权限模式会减少或改变 DSH 的确认步骤。', acknowledge: '我已了解风险，并愿意继续', enable: '启用',
      }
      elements.permissionConfirmTitle.textContent = copy.title
      elements.permissionConfirmText.textContent = copy.description
      elements.permissionConfirmEnable.textContent = copy.enable
      elements.permissionConfirmEnable.disabled = Boolean(p.busy || !elements.permissionAck.checked)
      elements.permissionConfirmCancel.disabled = Boolean(p.busy)
      return
    }
    if (p.loading) {
      elements.permissionOptions.innerHTML = '<p class="permission-loading">正在读取权限模式…</p>'
      return
    }
    if (p.error) {
      elements.permissionOptions.innerHTML = '<p class="permission-error" role="alert">' + esc(errorMessage(p.error)) + '</p><button type="button" class="empty-action" data-permission-action="retry">再试一次</button>'
      return
    }
    var options = p.catalog && Array.isArray(p.catalog.options) ? p.catalog.options : []
    if (!options.length) {
      elements.permissionOptions.innerHTML = '<p class="permission-error">DSH 没有提供可选的权限模式。</p>'
      return
    }
    var html = ''
    options.forEach(function (option) {
      if (!option || typeof option.value !== 'string' || !option.value) return
      var active = option.value === p.current
      html += '<button type="button" class="permission-option' + (active ? ' is-active' : '') + '" data-permission-preset="' + esc(option.value) + '" role="radio" aria-checked="' + (active ? 'true' : 'false') + '"' + (p.busy ? ' disabled' : '') + '>'
      html += '<span class="permission-option-mark" aria-hidden="true">' + (active ? '<svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>' : '') + '</span>'
      html += '<span class="permission-option-copy"><strong>' + esc(permissionOptionLabel(option)) + '</strong><span>' + esc(permissionDescription(option)) + '</span></span>'
      if (option.value === 'danger-full-access') html += '<span class="permission-option-risk">高风险</span>'
      else if (option.value === 'auto') html += '<span class="permission-option-risk">实验</span>'
      html += '</button>'
    })
    elements.permissionOptions.innerHTML = html
  }

  function preparePermissionSheet() {
    var p = state.permissions
    if (!state.config || !state.chat.id) return
    var sid = state.chat.id
    p.sessionId = sid
    p.catalog = null
    p.current = currentPermissionForChat()
    p.loading = true
    p.error = null
    p.pendingPreset = null
    p.busy = false
    elements.permissionAck.checked = false
    elements.permissionConfirmEnable.disabled = true
    renderPermissionSheet()
    apiFetch('/api/permissions?sessionId=' + encodeURIComponent(sid), { timeout: 15000 }).then(function (result) {
      if (state.permissions.sessionId !== sid) return
      state.permissions.loading = false
      state.permissions.catalog = result && result.catalog ? result.catalog : null
      if (result && typeof result.currentValue === 'string') {
        state.permissions.current = result.currentValue
        if (state.chat.id === sid && state.chat.detail && state.chat.detail.session) state.chat.detail.session.permission = result.currentValue
      }
      if (state.ui.sheet === 'permission') renderPermissionSheet()
      renderPermissionChip()
    }).catch(function (error) {
      if (state.permissions.sessionId !== sid) return
      state.permissions.loading = false
      state.permissions.error = error
      if (state.ui.sheet === 'permission') renderPermissionSheet()
    })
  }

  function openPermissionSheet() {
    if (!state.config || !state.chat.id) return
    if (!supportsPermissions()) {
      showToast('电脑端 DSH 需要重启并更新到支持权限模式的版本后才能调整。')
      return
    }
    openSheet('permission')
  }

  function setPermissionPreset(preset) {
    if (!preset || !state.config || !state.chat.id) return
    var p = state.permissions
    if (p.busy) return
    var sid = state.chat.id
    p.busy = true
    p.error = null
    renderPermissionSheet()
    apiFetch('/api/sessions/' + encodeURIComponent(sid) + '/permission', {
      method: 'POST',
      timeout: 15000,
      body: { preset: preset, acknowledge: requiresPermissionConfirmation(preset) ? true : undefined },
    }).then(function (result) {
      if (state.permissions.sessionId !== sid) return
      p.busy = false
      p.pendingPreset = null
      var current = result && typeof result.currentValue === 'string' ? result.currentValue : preset
      p.current = current
      if (state.chat.id === sid && state.chat.detail && state.chat.detail.session) state.chat.detail.session.permission = current
      var cached = cachedSession(sid)
      if (cached) cached.permission = current
      closeSheet()
      renderPermissionChip()
      refreshSessions({ silent: true })
      showToast('当前会话权限：' + permissionLabel(current))
    }).catch(function (error) {
      if (state.permissions.sessionId !== sid) return
      p.busy = false
      if (error && error.code === 'UNAUTHORIZED') return
      p.error = error
      p.pendingPreset = null
      renderPermissionSheet()
      showToast(errorMessage(error))
    })
  }

  function choosePermissionPreset(preset) {
    var p = state.permissions
    if (!preset || p.busy || p.loading || p.error) return
    if (preset === p.current) return
    if (requiresPermissionConfirmation(preset)) {
      p.pendingPreset = preset
      elements.permissionAck.checked = false
      renderPermissionSheet()
      return
    }
    setPermissionPreset(preset)
  }

  function approvalReasonText(approval) {
    if (approval && approval.displayReason && typeof approval.displayReason === 'object') {
      var keys = ['zh-CN', 'zh', 'zh_CN', 'en']
      for (var i = 0; i < keys.length; i += 1) {
        var text = approval.displayReason[keys[i]]
        if (typeof text === 'string' && text.trim()) return text.trim()
      }
    }
    if (approval && typeof approval.reason === 'string' && approval.reason.trim()) return approval.reason.trim()
    return 'DSH 需要你确认一项操作。'
  }

  function sortedApprovals() {
    if (!state.config || !supportsPermissions()) return []
    return (state.approvals || []).slice().sort(function (a, b) { return (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0) })
  }

  function renderApprovals() {
    var list = sortedApprovals()
    var current = state.route.name === 'chat' && state.chat.id
      ? list.filter(function (approval) { return approval.sessionId === state.chat.id })
      : []
    var active = current[0] || null
    if (elements.approvalPanel) {
      elements.approvalPanel.hidden = !active
      if (active) {
        elements.approvalTool.textContent = active.toolName || '工具操作'
        elements.approvalReason.textContent = approvalReasonText(active)
        elements.approvalQueueText.hidden = current.length <= 1
        elements.approvalQueueText.textContent = current.length > 1 ? '这个会话还有 ' + (current.length - 1) + ' 个审批等待处理。' : ''
        elements.approvalAllowBtn.disabled = Boolean(state.approvalBusy)
        elements.approvalRejectBtn.disabled = Boolean(state.approvalBusy)
      }
    }
    if (elements.approvalListBanner) {
      var showBanner = state.route.name === 'list' && list.length > 0
      elements.approvalListBanner.hidden = !showBanner
      if (showBanner) elements.approvalListBannerText.textContent = '有 ' + list.length + ' 个权限审批等待处理'
    }
  }

  function refreshApprovals() {
    if (!state.config || !supportsPermissions()) return Promise.resolve()
    if (state.approvalsFetchPromise) return state.approvalsFetchPromise
    var promise = apiFetch('/api/approvals', { timeout: 12000 }).then(function (result) {
      state.approvalsAt = Date.now()
      if (!state.config) return
      state.approvals = result && Array.isArray(result.approvals) ? result.approvals : []
      renderApprovals()
    }).catch(function (error) {
      state.approvalsAt = Date.now()
      if (error && error.code === 'UNAUTHORIZED') return
    }).finally(function () {
      if (state.approvalsFetchPromise === promise) state.approvalsFetchPromise = null
    })
    state.approvalsFetchPromise = promise
    return promise
  }

  function submitApproval(decision) {
    if (state.approvalBusy || !state.config || state.route.name !== 'chat') return
    var list = sortedApprovals().filter(function (approval) { return approval.sessionId === state.chat.id })
    var active = list[0]
    if (!active || !active.id) return
    if (decision !== 'allow' && decision !== 'reject') return
    state.approvalBusy = true
    renderApprovals()
    var id = active.id
    apiFetch('/api/approvals/' + encodeURIComponent(id) + '/decision', {
      method: 'POST', timeout: 16000, body: { decision: decision }, 
    }).then(function () {
      state.approvalBusy = false
      state.approvals = (state.approvals || []).filter(function (approval) { return approval.id !== id })
      renderApprovals()
      showToast(decision === 'allow' ? '已允许这次操作。' : '已拒绝这次操作。')
      refreshApprovals()
    }).catch(function (error) {
      state.approvalBusy = false
      if (error && error.code === 'UNAUTHORIZED') return
      renderApprovals()
      if (error && error.status === 404) {
      showToast('这个审批已经结束。')
        refreshApprovals()
      } else {
        showToast(errorMessage(error))
      }
    })
  }

  /* ---------------- DSH user questions ---------------- */

  function supportsQuestions() {
    return Boolean(state.config && bridgeSupports(1, 2, 6))
  }

  function sortedQuestions() {
    return (state.questions || []).slice().sort(function (a, b) {
      return (Number(a && a.createdAt) || 0) - (Number(b && b.createdAt) || 0)
    })
  }

  function activeQuestionForChat() {
    if (state.route.name !== 'chat' || !state.chat.id) return null
    return sortedQuestions().find(function (item) { return item && item.sessionId === state.chat.id }) || null
  }

  function ensureQuestionDraft(active) {
    if (!active) {
      state.questionDraft = null
      state.questionViewSig = ''
      return
    }
    if (!state.questionDraft || state.questionDraft.batchId !== active.id) {
      var answers = {}
      ;(active.questions || []).forEach(function (q) { answers[q.id] = { selected: [], custom: '' } })
      state.questionDraft = { batchId: active.id, answers: answers }
      state.questionViewSig = ''
      state.questionError = null
    }
    ;(active.questions || []).forEach(function (q) {
      if (!state.questionDraft.answers[q.id]) state.questionDraft.answers[q.id] = { selected: [], custom: '' }
    })
  }

  function renderQuestions() {
    if (!elements.questionPanel) return
    var supported = supportsQuestions()
    var all = supported ? sortedQuestions() : []
    if (elements.questionListBanner) {
      var showBanner = supported && state.route.name === 'list' && all.length > 0
      elements.questionListBanner.hidden = !showBanner
      if (showBanner) elements.questionListBannerText.textContent = '有 ' + all.length + ' 个提问等待回答'
    }
    var active = activeQuestionForChat()
    if (!supported || !active) {
      elements.questionPanel.hidden = true
      elements.questionList.innerHTML = ''
      state.questionDraft = null
      state.questionViewSig = ''
      return
    }
    ensureQuestionDraft(active)
    elements.questionPanel.hidden = false
    var queue = all.filter(function (item) { return item && item.sessionId === active.sessionId })
    elements.questionQueueText.hidden = queue.length <= 1
    elements.questionQueueText.textContent = queue.length > 1 ? '这个会话还有 ' + (queue.length - 1) + ' 个提问等待回答' : ''
    elements.questionError.hidden = !state.questionError
    if (state.questionError) elements.questionError.textContent = errorMessage(state.questionError)
    elements.questionSubmitBtn.disabled = Boolean(state.questionBusy)
    elements.questionSubmitBtn.textContent = state.questionBusy ? '正在提交…' : '提交回答'
    var draft = state.questionDraft
    var sigParts = [active.id]
    ;(active.questions || []).forEach(function (q) {
      var d = draft.answers[q.id] || { selected: [] }
      sigParts.push(q.id + ':' + (d.selected || []).join('\u001f'))
    })
    var sig = sigParts.join('\u001e')
    if (state.questionViewSig === sig) return
    state.questionViewSig = sig
    var html = ''
    ;(active.questions || []).forEach(function (q, qi) {
      var d = draft.answers[q.id] || { selected: [], custom: '' }
      var multi = q.multiSelect === true
      html += '<div class="question-item" data-question-item="' + qi + '">'
      if (q.header) html += '<p class="question-kicker">' + esc(q.header) + '</p>'
      html += '<p class="question-title">' + esc(q.question) + '</p>'
      if (q.detail) html += '<p class="question-detail">' + esc(q.detail) + '</p>'
      var options = Array.isArray(q.options) ? q.options : []
      if (options.length) {
        html += '<div class="question-options" role="' + (multi ? 'group' : 'radiogroup') + '" aria-label="' + esc(q.question) + '">'
        options.forEach(function (opt, oi) {
          var checked = d.selected.indexOf(opt.label) >= 0
          html += '<button type="button" class="question-option' + (checked ? ' is-selected' : '') + '" data-question-index="' + qi + '" data-option-index="' + oi + '" data-question-multi="' + (multi ? 'true' : 'false') + '" role="' + (multi ? 'checkbox' : 'radio') + '" aria-checked="' + (checked ? 'true' : 'false') + '"' + (state.questionBusy ? ' disabled' : '') + '>'
          html += '<span class="question-option-mark" aria-hidden="true">' + (checked ? '<svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>' : '') + '</span>'
          html += '<span class="question-option-copy"><strong>' + esc(opt.label) + '</strong>' + (opt.description ? '<span>' + esc(opt.description) + '</span>' : '') + '</span>'
          html += '</button>'
        })
        html += '</div>'
      }
      var label = !options.length ? '你的回答' : (multi ? '补充回答（可选）' : '其他回答（可选，填写后替代选项）')
      html += '<label class="question-custom"><span>' + label + '</span><input type="text" data-question-custom="' + qi + '" value="' + esc(d.custom || '') + '" maxlength="2000" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="输入文字回答" aria-label="' + esc(q.question) + ' 的文字回答"' + (state.questionBusy ? ' disabled' : '') + '></label>'
      html += '</div>'
    })
    elements.questionList.innerHTML = html
  }

  function refreshQuestions() {
    if (!state.config || !supportsQuestions()) return Promise.resolve()
    if (state.questionsFetchPromise) return state.questionsFetchPromise
    var promise = apiFetch('/api/questions', { timeout: 12000 }).then(function (result) {
      state.questionsAt = Date.now()
      if (!state.config) return
      state.questions = result && Array.isArray(result.questions) ? result.questions : []
      renderQuestions()
    }).catch(function (error) {
      state.questionsAt = Date.now()
      if (error && error.code === 'UNAUTHORIZED') return
    }).finally(function () {
      if (state.questionsFetchPromise === promise) state.questionsFetchPromise = null
    })
    state.questionsFetchPromise = promise
    return promise
  }

  function toggleQuestionOption(questionIndex, optionIndex) {
    var active = activeQuestionForChat()
    if (!active || state.questionBusy) return
    ensureQuestionDraft(active)
    var q = active.questions[questionIndex]
    if (!q || !Array.isArray(q.options)) return
    var opt = q.options[optionIndex]
    if (!opt || typeof opt.label !== 'string') return
    var d = state.questionDraft.answers[q.id]
    if (q.multiSelect === true) {
      var at = d.selected.indexOf(opt.label)
      if (at >= 0) d.selected.splice(at, 1)
      else d.selected.push(opt.label)
    } else {
      d.selected = d.selected.length === 1 && d.selected[0] === opt.label ? [] : [opt.label]
      d.custom = ''
    }
    state.questionError = null
    renderQuestions()
  }

  function submitQuestionAnswer() {
    if (state.questionBusy) return
    var active = activeQuestionForChat()
    if (!active) return
    ensureQuestionDraft(active)
    var draft = state.questionDraft
    var answers = []
    ;(active.questions || []).forEach(function (q) {
      var d = draft.answers[q.id] || { selected: [], custom: '' }
      var custom = String(d.custom == null ? '' : d.custom).trim().slice(0, 2000)
      var options = Array.isArray(q.options) ? q.options : []
      var selected = (Array.isArray(d.selected) ? d.selected : []).filter(function (label) {
        return options.some(function (opt) { return opt.label === label })
      })
      if (q.multiSelect === true) {
        selected = options.filter(function (opt) { return selected.indexOf(opt.label) >= 0 }).map(function (opt) { return opt.label })
        var multiAnswer = { id: q.id, selected: selected }
        if (custom) multiAnswer.custom = custom
        answers.push(multiAnswer)
      } else {
        selected = selected.slice(0, 1)
        if (custom) answers.push({ id: q.id, selected: [], custom: custom })
        else answers.push({ id: q.id, selected: selected })
      }
    })
    state.questionBusy = true
    state.questionError = null
    renderQuestions()
    apiFetch('/api/questions/' + encodeURIComponent(active.id) + '/answer', {
      method: 'POST', timeout: 30000, body: { answers: answers },
    }).then(function () {
      state.questionBusy = false
      state.questions = (state.questions || []).filter(function (item) { return item.id !== active.id })
      state.questionDraft = null
      state.questionViewSig = ''
      state.questionError = null
      showToast('回答已发送给 DSH。')
      renderQuestions()
      refreshQuestions()
    }).catch(function (error) {
      state.questionBusy = false
      if (error && error.code === 'UNAUTHORIZED') return
      state.questionError = error
      if (error && error.status === 404) {
      showToast('这个提问已经结束。')
        refreshQuestions()
      }
      renderQuestions()
    })
  }

  function clearApprovalState() {
    state.approvals = []
    state.approvalsAt = 0
    state.approvalBusy = false
    state.questions = []
    state.questionsAt = 0
    state.questionsFetchPromise = null
    state.questionBusy = false
    state.questionError = null
    state.questionDraft = null
    state.questionViewSig = ''
    state.permissions.sessionId = null
    state.permissions.catalog = null
    state.permissions.current = ''
    state.permissions.loading = false
    state.permissions.error = null
    state.permissions.pendingPreset = null
    state.permissions.busy = false
    state.quota.data = null
    state.quota.loading = false
    state.quota.error = null
    state.quota.loadedAt = 0
    state.quota.fetchPromise = null
    state.models.data = null
    state.models.loading = false
    state.models.error = null
    state.models.fetchPromise = null
    state.models.busy = false
    state.models.selectError = null
    state.models.pending = null
    if (elements.permissionAck) elements.permissionAck.checked = false
    renderApprovals()
    renderQuestions()
    renderPermissionChip()
    renderQuota()
    renderModelControls()
  }

  function renderChatHeader() {
    var detail = state.chat.detail
    var cached = cachedSession(state.chat.id)
    var title = (detail && detail.session && detail.session.title) || (cached && cached.title) || '会话'
    elements.chatTitle.textContent = title
    var running = detail ? Boolean(detail.state && detail.state.running) : Boolean(cached && cached.running)
    var subagents = detail && Array.isArray(detail.subagents) ? detail.subagents : []
    var subagentsRunning = subagents.filter(function (item) { return item && item.running }).length
    var activity = detail && detail.activity
    var sub = ''
    if (!detail && state.chat.error) sub = '读取失败'
    else if (!detail) sub = running ? 'DSH 正在处理…' : '正在读取对话'
    else if (running) {
      var currentTool = detail.progress && detail.progress.current
      var currentLabel = currentTool && currentTool.title || activity && activity.title || activity && activity.name || '工具'
      sub = activity && activity.kind === 'tool' ? '正在使用 ' + currentLabel + '…' : 'DSH 正在思考与生成…'
    }
    else if (subagentsRunning > 0) sub = subagentsRunning + ' 个子智能体正在工作…'
    else sub = (detail.session && detail.session.workspace) ? detail.session.workspace + ' · 已同步' : '对话已同步'
    elements.chatSubText.textContent = sub
    elements.chatSub.classList.toggle('is-running', Boolean(running || subagentsRunning > 0))
    elements.stopBtn.hidden = !running
    renderPermissionChip()
    renderModelControls()
  }

  function skeletonMessages() {
    return [
      '<div class="skeleton-msg user"><div class="skeleton skeleton-bubble"></div></div>',
      '<div class="skeleton-msg assistant"><div class="skeleton skeleton-bubble"></div></div>',
      '<div class="skeleton-msg user"><div class="skeleton skeleton-bubble" style="width:44%;height:43px"></div></div>',
      '<div class="skeleton-msg assistant"><div class="skeleton skeleton-bubble" style="height:124px"></div></div>',
    ].join('')
  }

  function chatSignature() {
    var detail = state.chat.detail
    if (!detail) return ''
    return hashText(JSON.stringify({
      s: detail.state || null,
      a: detail.activity || null,
      p: detail.progress || null,
      sg: detail.subagents || null,
      sgR: detail.subagentsRunning == null ? null : detail.subagentsRunning,
      t: detail.session && detail.session.title,
      r: detail.session && detail.session.running,
      h: Boolean(detail.hasMore),
      n: detail.nextBefore,
      m: (detail.messages || []).map(function (m) { return [m.id, m.seq, m.time, m.text, m.fileRefs || [], m.attachments || [], m.hasText] }),
    }))
  }

  /* ---------------- in-app file viewer ---------------- */

  var FILE_KIND_LABELS = { image: '图片', pdf: 'PDF 文档', markdown: 'Markdown 文档', text: '文本文件', audio: '音频', video: '视频', archive: '压缩包', apk: 'Android 安装包', ipa: 'iOS 安装包', installer: '安装程序', other: '文件' }
  var FILE_PREVIEW_TEXT_LIMIT = 1200 * 1024
  var FILE_DOWNLOAD_LIMIT = 256 * 1024 * 1024

  function fileKindLabel(kind) { return FILE_KIND_LABELS[kind] || '文件' }

  function formatBytes(bytes) {
    var value = Number(bytes) || 0
    if (value < 1024) return value + ' B'
    if (value < 1024 * 1024) return (value / 1024).toFixed(value < 10240 ? 1 : 0) + ' KB'
    if (value < 1024 * 1024 * 1024) return (value / 1024 / 1024).toFixed(value < 10485760 ? 1 : 0) + ' MB'
    return (value / 1024 / 1024 / 1024).toFixed(1) + ' GB'
  }

  function fileKindIcon(kind) {
    var glyph = '<path d="M7 3.5h7l4 4V20.5H7z"/><path d="M14 3.5v4h4M9.5 12h5M9.5 15.5h5"/>'
    if (kind === 'image') glyph = '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><circle cx="8.5" cy="9.5" r="1.4"/><path d="m5 17 4.5-4.2 3 2.7 2-1.8 3.5 3.3"/>'
    else if (kind === 'audio') glyph = '<path d="M9 17V6l9-2v11"/><circle cx="7" cy="17" r="2.2"/><circle cx="16" cy="15" r="2.2"/>'
    else if (kind === 'video') glyph = '<rect x="3.5" y="5.5" width="17" height="13" rx="2.5"/><path d="m10 9.3 5.2 2.7-5.2 2.7z"/>'
    else if (kind === 'archive' || kind === 'apk' || kind === 'ipa' || kind === 'installer') glyph = '<path d="M5 7.5h14v12H5zM4 4.5h16v3H4zM10 11.5h4"/>'
    else if (kind === 'pdf') glyph = '<path d="M7 3.5h7l4 4V20.5H7z"/><path d="M14 3.5v4h4M9 11.5h6M9 15h3"/>'
    return '<svg class="file-kind-icon" viewBox="0 0 24 24" aria-hidden="true">' + glyph + '</svg>'
  }

  function fileMetaLabel(ref) {
    var parts = [fileKindLabel(ref.kind), formatBytes(ref.size)]
    if (ref.lineStart) parts.push('L' + ref.lineStart + (ref.lineEnd && ref.lineEnd !== ref.lineStart ? '–L' + ref.lineEnd : ''))
    return parts.join(' · ')
  }

  function messageFileTray(message) {
    var refs = Array.isArray(message.fileRefs) ? message.fileRefs : []
    if (!refs.length) return ''
    var html = '<div class="file-tray" role="group" aria-label="消息中的文件">'
    for (var i = 0; i < refs.length; i += 1) {
      var ref = refs[i]
      html += '<button type="button" class="file-chip" data-file-index="' + i + '" aria-label="打开文件：' + esc(ref.name) + '">'
      html += '<span class="file-chip-icon" aria-hidden="true">' + fileKindIcon(ref.kind) + '</span>'
      html += '<span class="file-chip-copy"><strong>' + esc(ref.label || ref.name) + '</strong><span>' + esc((ref.label && ref.label !== ref.name ? ref.name + ' · ' : '') + fileMetaLabel(ref)) + '</span></span>'
      html += '<svg class="file-chip-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg></button>'
    }
    return html + '</div>'
  }

  function fileViewerContent(ref, contentHtml) {
    var source = ref.source === 'attachment' ? '会话附件 · ' + (ref.name || '附件') : (ref.path || ref.name || '')
    return '<p class="file-viewer-path" title="' + esc(source) + '">' + esc(source) + '</p>' + contentHtml
  }

  function fileApiPath(ref) {
    if (ref.source === 'attachment') {
      if (ref.attachmentType === 'image' && ref.url) return ref.url
      var kind = ref.attachmentType === 'image' ? 'image' : 'file'
      return '/api/sessions/' + encodeURIComponent(state.chat.id) + '/attachments/' + kind + '?attachmentId=' + encodeURIComponent(ref.attachmentId)
    }
    return '/api/sessions/' + encodeURIComponent(state.chat.id) + '/file?path=' + encodeURIComponent(ref.path)
  }

  function sourceLinesHtml(text, ref) {
    var lines = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n')
    var cap = 4000
    var clipped = lines.length > cap
    if (clipped) lines = lines.slice(0, cap)
    var start = Number(ref.lineStart) || 0
    var end = Number(ref.lineEnd) || start
    var html = ''
    for (var i = 0; i < lines.length; i += 1) {
      var lineNo = i + 1
      var target = start > 0 && lineNo >= start && lineNo <= end
      html += '<div class="file-source-line' + (target ? ' is-target' : '') + '"><span class="file-source-no" aria-hidden="true">' + lineNo + '</span><span class="file-source-text">' + esc(lines[i] === '' ? ' ' : lines[i]) + '</span></div>'
    }
    if (clipped) html += '<div class="file-source-note">仅显示前 ' + cap + ' 行；完整内容请下载文件。</div>'
    return html
  }

  async function renderFilePreview(blob, ref, requestId) {
    var kind = ref.kind || 'other'
    var stale = function () { return requestId !== state.file.requestId || !state.file.open }
    var downloadOk = ref.size <= FILE_DOWNLOAD_LIMIT
    elements.fileViewerDownloadBtn.hidden = !downloadOk
    if (stale()) return
    var url = ''
    if (kind === 'image') {
      url = URL.createObjectURL(blob)
      state.file.blobUrl = url
      elements.fileViewerBody.innerHTML = fileViewerContent(ref, '<div class="file-image-wrap"><img class="file-image" alt="' + esc(ref.name) + '" src="' + url + '"></div>')
    } else if (kind === 'pdf') {
      url = URL.createObjectURL(blob)
      state.file.blobUrl = url
      elements.fileViewerBody.innerHTML = fileViewerContent(ref, '<div class="file-pdf-wrap"><iframe class="file-pdf" title="' + esc(ref.name) + '" src="' + url + '"></iframe></div><p class="file-viewer-hint">如果 PDF 没有显示，可以点右上角下载文件到本机。</p>')
    } else if (kind === 'audio' || kind === 'video') {
      url = URL.createObjectURL(blob)
      state.file.blobUrl = url
      if (kind === 'audio') {
        elements.fileViewerBody.innerHTML = fileViewerContent(ref, '<div class="file-media-card"><div class="file-large-icon">' + fileKindIcon('audio') + '</div><strong>' + esc(ref.name) + '</strong><audio class="file-audio" controls preload="metadata" src="' + url + '"></audio></div>')
      } else {
        elements.fileViewerBody.innerHTML = fileViewerContent(ref, '<video class="file-video" controls playsinline preload="metadata" src="' + url + '"></video>')
      }
    } else if (kind === 'markdown' || kind === 'text') {
      if (blob.size > FILE_PREVIEW_TEXT_LIMIT) {
        elements.fileViewerBody.innerHTML = fileViewerContent(ref, '<div class="file-not-previewable"><div class="file-large-icon">' + fileKindIcon(kind) + '</div><strong>文件较大，无法直接预览</strong><p>这个文件有 ' + esc(formatBytes(ref.size)) + '，可以点右上角下载到本机，或回到电脑上打开。</p></div>')
      } else {
        var text = await blob.text()
        if (stale()) return
        state.file.text = text
        if (kind === 'markdown' && !ref.lineStart) {
          elements.fileViewerBody.innerHTML = fileViewerContent(ref, '<div class="assistant-card file-document">' + MD.render(text) + '</div>')
        } else {
          elements.fileViewerBody.innerHTML = fileViewerContent(ref, '<div class="file-source" tabindex="0" role="region" aria-label="文件内容">' + sourceLinesHtml(text, ref) + '</div>')
          var targetLine = elements.fileViewerBody.querySelector('.file-source-line.is-target')
          if (targetLine && targetLine.scrollIntoView) {
            try { targetLine.scrollIntoView({ block: 'center' }) } catch (error) {}
          }
        }
      }
    } else {
      elements.fileViewerBody.innerHTML = fileViewerContent(ref, '<div class="file-not-previewable"><div class="file-large-icon">' + fileKindIcon(kind) + '</div><strong>' + esc(ref.name) + '</strong><p>' + esc(fileKindLabel(kind)) + ' · ' + esc(formatBytes(ref.size)) + '。这个类型暂不支持在手机内预览，可以下载到本机或回到电脑打开。</p></div>')
    }
    if (stale()) return
    elements.fileViewerDownloadBtn.disabled = !downloadOk
  }

  function openFileViewer(ref, trigger) {
    if (!ref || !state.config || !state.chat.id) return
    if (state.file.blobUrl) {
      try { URL.revokeObjectURL(state.file.blobUrl) } catch (error) {}
    }
    state.file.requestId += 1
    var requestId = state.file.requestId
    state.file.open = true
    state.file.ref = ref
    state.file.trigger = trigger || null
    state.file.loading = true
    state.file.error = null
    state.file.blob = null
    state.file.blobUrl = ''
    state.file.text = ''
    state.file.downloadBusy = false
    elements.fileViewerTitle.textContent = ref.name || ref.label || '文件'
    elements.fileViewerSub.textContent = fileMetaLabel(ref)
    elements.fileViewerDownloadBtn.hidden = false
    elements.fileViewerDownloadBtn.disabled = true
    elements.fileViewer.hidden = false
    elements.fileViewerBody.innerHTML = fileViewerContent(ref, '<div class="file-viewer-loading" role="status"><span class="file-spinner" aria-hidden="true"></span><span>正在读取文件…</span></div>')
    try { elements.fileViewerCloseBtn.focus({ preventScroll: true }) } catch (error) {}
    apiFetchBlob(fileApiPath(ref), { timeout: 120000 }).then(function (blob) {
      if (requestId !== state.file.requestId) return
      state.file.loading = false
      state.file.blob = blob
      return renderFilePreview(blob, ref, requestId)
    }).catch(function (error) {
      if (requestId !== state.file.requestId) return
      state.file.loading = false
      state.file.error = error
      elements.fileViewerBody.innerHTML = fileViewerContent(ref, '<div class="file-viewer-error" role="alert"><strong>无法读取这个文件</strong><p>' + esc(errorMessage(error)) + '</p><button type="button" class="empty-action" data-file-action="retry">再试一次</button></div>')
    })
  }

  function closeFileViewer() {
    if (!state.file.open) return
    var trigger = state.file.trigger
    state.file.requestId += 1
    if (state.file.blobUrl) {
      try { URL.revokeObjectURL(state.file.blobUrl) } catch (error) {}
    }
    state.file.open = false
    state.file.ref = null
    state.file.trigger = null
    state.file.loading = false
    state.file.error = null
    state.file.blob = null
    state.file.blobUrl = ''
    state.file.text = ''
    state.file.downloadBusy = false
    elements.fileViewer.hidden = true
    elements.fileViewerBody.innerHTML = ''
    elements.fileViewerDownloadBtn.hidden = true
    if (trigger && document.contains(trigger)) {
      try { trigger.focus({ preventScroll: true }) } catch (error) {}
    }
  }

  function triggerFileDownload(blob, name) {
    try {
      var url = URL.createObjectURL(blob)
      var anchor = document.createElement('a')
      anchor.href = url
      anchor.download = name || 'file'
      anchor.rel = 'noopener'
      anchor.style.display = 'none'
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      setTimeout(function () { try { URL.revokeObjectURL(url) } catch (error) {} }, 60000)
      showToast('已开始下载：' + (name || '文件'))
    } catch (error) {
      showToast('这台设备无法直接下载，请回到电脑打开这个文件。')
    }
  }

  function downloadCurrentFile() {
    var ref = state.file.ref
    if (!ref || state.file.downloadBusy || ref.size > FILE_DOWNLOAD_LIMIT) return
    if (window.DSHPocket && typeof window.DSHPocket.shareFile === 'function') {
      state.file.downloadBusy = true
      elements.fileViewerDownloadBtn.disabled = true
      var shareRequestId = state.file.requestId
      var shareURL = state.config.baseUrl + fileApiPath(ref)
      var finishShare = function () {
        if (shareRequestId === state.file.requestId) {
          state.file.downloadBusy = false
          elements.fileViewerDownloadBtn.disabled = false
        }
      }
      try {
        Promise.resolve(window.DSHPocket.shareFile({ url: shareURL, token: state.config.token, filename: ref.name })).then(function (shared) {
          finishShare()
          if (shared) showToast('已打开系统分享')
          else downloadFileToDevice(ref, shareRequestId)
        }, function () { finishShare(); downloadFileToDevice(ref, shareRequestId) })
      } catch (error) {
        finishShare()
        downloadFileToDevice(ref, shareRequestId)
      }
      return
    }
    downloadFileToDevice(ref, state.file.requestId)
  }

  function downloadFileToDevice(ref, requestId) {
    if (!ref || requestId !== state.file.requestId) return
    if (state.file.blob) {
      triggerFileDownload(state.file.blob, ref.name)
      return
    }
    if (state.file.downloadBusy || ref.size > FILE_DOWNLOAD_LIMIT) return
    state.file.downloadBusy = true
    elements.fileViewerDownloadBtn.disabled = true
    apiFetchBlob(fileApiPath(ref), { timeout: 120000 }).then(function (blob) {
      if (requestId !== state.file.requestId) return
      state.file.blob = blob
      triggerFileDownload(blob, ref.name)
    }).catch(function (error) {
      if (requestId !== state.file.requestId) return
      showToast(errorMessage(error))
    }).finally(function () {
      if (requestId === state.file.requestId) {
        state.file.downloadBusy = false
        elements.fileViewerDownloadBtn.disabled = false
      }
    })
  }

  function renderUserText(text) {
    var source = String(text || '')
    var output = ''
    var last = 0
    var pattern = /!?\[([^\]\n]{1,300})\]\((?:<([^>\n]{1,1000})>|([^)\n]{1,1000}))\)/g
    var match
    while ((match = pattern.exec(source))) {
      output += esc(source.slice(last, match.index))
      var dest = String(match[2] !== undefined ? match[2] : match[3] || '').trim()
      var title = /\s+["'][^"']*["']\s*$/.exec(dest)
      var href = title ? dest.slice(0, title.index).trim() : dest
      if (/^https?:\/\//i.test(href)) output += '<a href="' + esc(href) + '" rel="noopener noreferrer">' + esc(match[1]) + '</a>'
      else if (/^(?:mailto:|tel:|data:|javascript:|\/\/)/i.test(href)) output += esc(match[0])
      else output += '<span class="md-local-ref">' + esc(match[1]) + '</span>'
      last = match.index + match[0].length
    }
    return output + esc(source.slice(last))
  }

  /* ---------------- attachments in messages + composer uploads ---------------- */

  var CLIENT_FILE_KIND_BY_EXT = {
    png: 'image', jpg: 'image', jpeg: 'image', gif: 'image', webp: 'image', bmp: 'image', heic: 'image', heif: 'image', svg: 'image', avif: 'image', tif: 'image', tiff: 'image',
    pdf: 'pdf', md: 'markdown', markdown: 'markdown', mdx: 'markdown',
    txt: 'text', log: 'text', json: 'text', yml: 'text', yaml: 'text', toml: 'text', ini: 'text', env: 'text', csv: 'text', xml: 'text', html: 'text', htm: 'text', css: 'text', scss: 'text', less: 'text', js: 'text', mjs: 'text', cjs: 'text', jsx: 'text', ts: 'text', tsx: 'text', py: 'text', java: 'text', kt: 'text', c: 'text', cc: 'text', cpp: 'text', h: 'text', hpp: 'text', cs: 'text', go: 'text', rs: 'text', rb: 'text', php: 'text', swift: 'text', sh: 'text', bash: 'text', zsh: 'text', ps1: 'text', cmd: 'text', bat: 'text', sql: 'text', patch: 'text', diff: 'text',
    mp3: 'audio', wav: 'audio', m4a: 'audio', aac: 'audio', ogg: 'audio', flac: 'audio', mp4: 'video', mov: 'video', m4v: 'video', mkv: 'video', webm: 'video', avi: 'video',
    zip: 'archive', rar: 'archive', '7z': 'archive', tar: 'archive', gz: 'archive', tgz: 'archive', bz2: 'archive', xz: 'archive',
    apk: 'apk', ipa: 'ipa', exe: 'installer', msi: 'installer', dmg: 'installer', pkg: 'installer', deb: 'installer', rpm: 'installer',
  }
  var ATTACHMENT_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']
  var MAX_UPLOAD_DRAFTS = 20
  var MAX_IMAGE_UPLOAD_BYTES = 50 * 1024 * 1024
  var MAX_FILE_UPLOAD_BYTES = 100 * 1024 * 1024

  function fileKindForName(name) {
    var value = String(name || '').toLowerCase()
    var dot = value.lastIndexOf('.')
    return (dot >= 0 && CLIENT_FILE_KIND_BY_EXT[value.slice(dot + 1)]) || 'other'
  }

  function attachmentKindOf(attachment) {
    if (!attachment) return 'other'
    if (attachment.kind) return attachment.kind
    return attachment.type === 'image' ? 'image' : fileKindForName(attachment.name || '')
  }

  function attachmentLabel(attachment) {
    return (attachment && attachment.name) || (attachment && attachment.type === 'image' ? '图片' : '附件')
  }

  function attachmentMeta(attachment) {
    var parts = [fileKindLabel(attachmentKindOf(attachment))]
    if (attachment.type === 'image' && attachment.width && attachment.height) parts.push(attachment.width + '×' + attachment.height)
    parts.push(formatBytes(attachment.bytes))
    if (attachment.pending) parts.push('发送中…')
    return parts.join(' · ')
  }

  function attachmentViewRef(attachment) {
    return {
      source: 'attachment',
      attachmentId: attachment.attachmentId,
      attachmentType: attachment.type,
      name: attachmentLabel(attachment),
      label: attachmentLabel(attachment),
      size: Number(attachment.bytes) || 0,
      kind: attachmentKindOf(attachment),
      lineStart: null,
      lineEnd: null,
      url: attachment.url || '',
      mediaType: attachment.mediaType || '',
    }
  }

  function attachmentImageSrc(attachment) {
    var url = attachment.url || ''
    if (!url) return ''
    return /^https?:\/\//i.test(url) ? url : state.config.baseUrl + url
  }

  function messageAttachmentsHtml(message) {
    var attachments = Array.isArray(message.attachments) ? message.attachments : []
    if (!attachments.length) return ''
    var images = []
    var files = []
    for (var i = 0; i < attachments.length; i += 1) {
      var attachment = attachments[i]
      if (!attachment) continue
      if (attachment.type === 'image' && attachment.url && !attachment.pending) images.push({ attachment: attachment, index: i })
      else files.push({ attachment: attachment, index: i })
    }
    var html = ''
    if (images.length) {
      html += '<div class="attachment-images count-' + Math.min(images.length, 4) + '" role="group" aria-label="消息中的图片">'
      images.forEach(function (entry) {
        var attachment = entry.attachment
        var label = attachmentLabel(attachment)
        html += '<button type="button" class="attachment-image-button" data-attachment-index="' + entry.index + '" aria-label="查看图片：' + esc(label) + '">'
        html += '<img class="attachment-image-thumb" src="' + esc(attachmentImageSrc(attachment)) + '" alt="' + esc(label) + '" loading="lazy">'
        html += '<span class="attachment-image-size">' + esc(formatBytes(attachment.bytes)) + '</span></button>'
      })
      html += '</div>'
    }
    if (files.length) {
      html += '<div class="file-tray attachment-tray" role="group" aria-label="消息中的附件">'
      files.forEach(function (entry) {
        var attachment = entry.attachment
        var label = attachmentLabel(attachment)
        var pending = Boolean(attachment.pending)
        html += pending
          ? '<div class="file-chip is-pending" role="listitem">'
          : '<button type="button" class="file-chip" data-attachment-index="' + entry.index + '" aria-label="打开附件：' + esc(label) + '">'
        html += '<span class="file-chip-icon" aria-hidden="true">' + fileKindIcon(attachmentKindOf(attachment)) + '</span>'
        html += '<span class="file-chip-copy"><strong>' + esc(label) + '</strong><span>' + esc(attachmentMeta(attachment)) + '</span></span>'
        if (!pending) html += '<svg class="file-chip-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>'
        html += pending ? '</div>' : '</button>'
      })
      html += '</div>'
    }
    return html
  }

  function visualAttachmentText(drafts) {
    var images = 0
    var names = []
    ;(drafts || []).forEach(function (draft) {
      if (draft.isImage) images += 1
      else names.push(draft.name)
    })
    var extras = []
    if (images > 0) extras.push('[图片' + (images > 1 ? ' ×' + images : '') + ']')
    if (names.length > 0) extras.push(names.length === 1 && names[0] ? '[文件：' + names[0] + ']' : '[文件 ×' + names.length + ']')
    return extras.join(' ')
  }

  function findUploadDraft(id) {
    var list = state.chat.uploadDrafts || []
    for (var i = 0; i < list.length; i += 1) if (list[i].id === id) return list[i]
    return null
  }

  function draftExists(draft) {
    return (state.chat.uploadDrafts || []).indexOf(draft) >= 0 || (state.chat.uploadInFlight || []).indexOf(draft) >= 0
  }

  function revokeDraftPreview(draft) {
    if (!draft || !draft.previewUrl) return
    try { URL.revokeObjectURL(draft.previewUrl) } catch (error) {}
    draft.previewUrl = ''
  }

  function clearUploadDrafts() {
    var groups = [state.chat.uploadDrafts || [], state.chat.uploadInFlight || []]
    groups.forEach(function (list) {
      list.forEach(function (draft) {
        if (draft.xhr) {
          try { draft.xhr.abort() } catch (error) {}
          draft.xhr = null
        }
        revokeDraftPreview(draft)
      })
    })
    state.chat.uploadDrafts = []
    state.chat.uploadInFlight = []
    renderComposerAttachments()
    updateComposer()
  }

  function draftStatusText(draft) {
    if (draft.status === 'uploading') return '上传中… ' + (draft.progress || 0) + '%'
    if (draft.status === 'ready') return '已就绪'
    if (draft.status === 'error') return '上传失败 · 点按重试'
    return '正在准备…'
  }

  function renderComposerAttachments() {
    if (!elements.composerAttachments) return
    var drafts = state.chat.uploadDrafts || []
    if (!drafts.length) {
      elements.composerAttachments.hidden = true
      elements.composerAttachments.innerHTML = ''
      return
    }
    var html = ''
    drafts.forEach(function (draft) {
      var kind = draft.isImage ? 'image' : (draft.kind || fileKindForName(draft.name))
      var status = draftStatusText(draft)
      html += '<div class="composer-attachment' + (draft.status === 'error' ? ' is-error' : '') + '" role="listitem" data-draft-id="' + esc(draft.id) + '">'
      if (draft.isImage && draft.previewUrl) {
        html += '<img class="composer-attachment-preview" src="' + esc(draft.previewUrl) + '" alt="">'
      } else {
        html += '<span class="composer-attachment-icon" aria-hidden="true">' + fileKindIcon(kind) + '</span>'
      }
      if (draft.status === 'error') {
        html += '<button type="button" class="composer-attachment-copy composer-attachment-retry" data-draft-retry="' + esc(draft.id) + '" aria-label="重试上传：' + esc(draft.name) + '"><strong>' + esc(draft.name) + '</strong><span data-draft-progress="' + esc(draft.id) + '">' + esc(status) + '</span></button>'
      } else {
        html += '<div class="composer-attachment-copy"><strong>' + esc(draft.name) + '</strong><span data-draft-progress="' + esc(draft.id) + '">' + esc(status) + '</span></div>'
      }
      html += '<button type="button" class="attachment-remove" data-draft-remove="' + esc(draft.id) + '" aria-label="移除附件：' + esc(draft.name) + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button>'
      html += '</div>'
    })
    elements.composerAttachments.innerHTML = html
    elements.composerAttachments.hidden = false
  }

  function addUploadDrafts(fileList) {
    if (!state.config || !state.chat.id) return
    var files = Array.prototype.slice.call(fileList || [])
    var drafts = state.chat.uploadDrafts || (state.chat.uploadDrafts = [])
    var room = MAX_UPLOAD_DRAFTS - drafts.length
    if (files.length > room) {
      showToast('一条消息最多添加 ' + MAX_UPLOAD_DRAFTS + ' 个附件')
      files = files.slice(0, Math.max(0, room))
    }
    if (!files.length) return
    var chatId = state.chat.id
    files.forEach(function (file) {
      var draft = {
        id: randomId(),
        file: file,
        name: (file.name || '附件').slice(0, 200),
        size: file.size || 0,
        mediaType: String(file.type || '').toLowerCase(),
        isImage: false,
        kind: fileKindForName(file.name),
        status: 'preparing',
        error: '',
        progress: 0,
        receiptId: '',
        previewUrl: '',
        xhr: null,
      }
      drafts.push(draft)
      prepareUploadDraft(draft, chatId)
    })
    renderComposerAttachments()
    updateComposer()
  }

  function replaceFileExtension(name, extension) {
    var base = String(name || 'image')
    var dot = base.lastIndexOf('.')
    if (dot > 0) base = base.slice(0, dot)
    return (base || 'image') + '.' + extension
  }

  async function convertImageFileToJpeg(file) {
    var bitmap = null
    var sourceUrl = ''
    try {
      if (typeof createImageBitmap === 'function') {
        try { bitmap = await createImageBitmap(file) } catch (error) {}
      }
      var source = bitmap
      if (!source) {
        sourceUrl = URL.createObjectURL(file)
        source = await new Promise(function (resolve, reject) {
          var image = new Image()
          image.onload = function () { resolve(image) }
          image.onerror = function () { reject(new Error('image decode failed')) }
          image.src = sourceUrl
        })
      }
      var width = source.width || source.naturalWidth || 0
      var height = source.height || source.naturalHeight || 0
      if (!width || !height) throw new Error('image dimensions unavailable')
      var scale = Math.min(1, 4096 / Math.max(width, height))
      var targetWidth = Math.max(1, Math.round(width * scale))
      var targetHeight = Math.max(1, Math.round(height * scale))
      var canvas = document.createElement('canvas')
      canvas.width = targetWidth
      canvas.height = targetHeight
      var context = canvas.getContext('2d')
      if (!context) throw new Error('canvas unavailable')
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, targetWidth, targetHeight)
      context.drawImage(source, 0, 0, targetWidth, targetHeight)
      var blob = await new Promise(function (resolve) { canvas.toBlob(resolve, 'image/jpeg', 0.9) })
      if (!blob) throw new Error('image conversion failed')
      return new File([blob], replaceFileExtension(file.name || 'image', 'jpg'), { type: 'image/jpeg', lastModified: Date.now() })
    } finally {
      if (bitmap && typeof bitmap.close === 'function') {
        try { bitmap.close() } catch (error) {}
      }
      if (sourceUrl) {
        try { URL.revokeObjectURL(sourceUrl) } catch (error) {}
      }
    }
  }

  async function prepareUploadDraft(draft, chatId) {
    if (!state.config || state.chat.id !== chatId || !draftExists(draft)) return
    try {
      var file = draft.file
      var mediaType = String(file.type || '').toLowerCase()
      var name = draft.name
      var isImage = ATTACHMENT_IMAGE_TYPES.indexOf(mediaType) >= 0
      var looksLikeUnsupportedImage = mediaType.indexOf('image/') === 0 && mediaType !== 'image/svg+xml'
        || (!mediaType && /\.(heic|heif|avif)$/i.test(name))
      if (!isImage && looksLikeUnsupportedImage) {
        try {
          file = await convertImageFileToJpeg(file)
          name = replaceFileExtension(name, 'jpg')
          mediaType = 'image/jpeg'
          isImage = true
        } catch (conversionError) {
          throw makeError('这个图片格式暂不支持，请选择 JPEG、PNG、WebP 或 GIF 图片。', 'unsupported_image')
        }
      }
      if (!state.config || state.chat.id !== chatId || !draftExists(draft)) return
      if (!file || !file.size) throw makeError('这个文件是空的，无法发送。', 'empty_file')
      if (isImage && file.size > MAX_IMAGE_UPLOAD_BYTES) throw makeError('图片过大，单张最多 50 MB。', 'file_too_large')
      if (!isImage && file.size > MAX_FILE_UPLOAD_BYTES) throw makeError('文件过大，单个最多 100 MB。', 'file_too_large')
      draft.file = file
      draft.name = name
      draft.size = file.size
      draft.mediaType = mediaType
      draft.isImage = isImage
      draft.kind = isImage ? 'image' : fileKindForName(name)
      revokeDraftPreview(draft)
      if (isImage) draft.previewUrl = URL.createObjectURL(file)
      renderComposerAttachments()
      updateComposer()
      uploadDraft(draft, chatId)
    } catch (error) {
      if (!state.config || state.chat.id !== chatId || !draftExists(draft)) return
      draft.status = 'error'
      draft.error = errorMessage(error)
      renderComposerAttachments()
      updateComposer()
      showToast(draft.error)
    }
  }

  function uploadDraft(draft, chatId) {
    if (!state.config || state.chat.id !== chatId || !draftExists(draft)) return
    draft.status = 'uploading'
    draft.progress = 0
    draft.error = ''
    renderComposerAttachments()
    updateComposer()
    var xhr = new XMLHttpRequest()
    draft.xhr = xhr
    var path = '/api/sessions/' + encodeURIComponent(chatId) + '/uploads?name=' + encodeURIComponent(draft.name) + '&kind=' + (draft.isImage ? 'image' : 'file')
    if (draft.isImage) path += '&mediaType=' + encodeURIComponent(draft.mediaType)
    xhr.open('POST', state.config.baseUrl + path, true)
    xhr.setRequestHeader('Authorization', 'Bearer ' + state.config.token)
    xhr.setRequestHeader('Content-Type', 'application/octet-stream')
    xhr.timeout = 20 * 60 * 1000
    xhr.upload.onprogress = function (event) {
      if (!event.lengthComputable || !event.total) return
      draft.progress = Math.min(99, Math.round(event.loaded / event.total * 100))
      var label = elements.composerAttachments && elements.composerAttachments.querySelector('[data-draft-progress="' + draft.id + '"]')
      if (label) label.textContent = '上传中… ' + draft.progress + '%'
    }
    var finish = function () {
      if (draft.xhr === xhr) draft.xhr = null
    }
    var fail = function (message) {
      if (draft.xhr !== xhr) return
      finish()
      if (!state.config || state.chat.id !== chatId || !draftExists(draft)) return
      draft.status = 'error'
      draft.error = message
      renderComposerAttachments()
      updateComposer()
      showToast(message)
    }
    xhr.onload = function () {
      if (draft.xhr !== xhr) return
      var data = null
      try { data = JSON.parse(xhr.responseText || '{}') } catch (error) {}
      if (xhr.status === 401) {
        finish()
        handleUnauthorized()
        return
      }
      if (!state.config || state.chat.id !== chatId || !draftExists(draft)) {
        finish()
        return
      }
      if (xhr.status >= 200 && xhr.status < 300 && data && data.receiptId) {
        finish()
        draft.status = 'ready'
        draft.progress = 100
        draft.receiptId = data.receiptId
        if (data.upload && typeof data.upload.name === 'string' && data.upload.name) draft.name = data.upload.name
        if (data.upload && Number(data.upload.bytes) > 0) draft.size = Number(data.upload.bytes)
        if (data.upload && typeof data.upload.mediaType === 'string' && data.upload.mediaType) draft.mediaType = data.upload.mediaType
        renderComposerAttachments()
        updateComposer()
        return
      }
      if (xhr.status === 404) fail('电脑端 DSH 仍在运行旧版，上传接口尚未加载。请完全退出并重新启动 DSH 后再试。')
      else fail((data && data.message) || ('上传失败（' + xhr.status + '）'))
    }
    xhr.onerror = function () { fail('附件上传失败，请检查网络后重试。') }
    xhr.ontimeout = function () { fail('附件上传超时，请点按重试。') }
    xhr.onabort = function () { finish() }
    try { xhr.send(draft.file) } catch (error) { fail('附件上传失败，请稍后重试。') }
  }

  function removeUploadDraft(id) {
    var list = state.chat.uploadDrafts || []
    var index = -1
    for (var i = 0; i < list.length; i += 1) if (list[i].id === id) index = i
    if (index < 0) return
    var draft = list[index]
    if (draft.xhr) {
      try { draft.xhr.abort() } catch (error) {}
      draft.xhr = null
    }
    revokeDraftPreview(draft)
    list.splice(index, 1)
    renderComposerAttachments()
    updateComposer()
  }

  function retryUploadDraft(id) {
    var draft = findUploadDraft(id)
    if (!draft || !state.config || !state.chat.id) return
    draft.status = 'preparing'
    draft.error = ''
    draft.progress = 0
    draft.receiptId = ''
    renderComposerAttachments()
    updateComposer()
    prepareUploadDraft(draft, state.chat.id)
  }

  function onAttachmentFileInputChange() {
    var files = elements.fileInput && elements.fileInput.files
    if (files && files.length) addUploadDrafts(files)
    if (elements.fileInput) elements.fileInput.value = ''
  }

  function messageHtml(message) {
    var pending = Boolean(message.pending)
    var attachments = Array.isArray(message.attachments) ? message.attachments : []
    var showText = message.hasText !== false || !attachments.length
    var attachmentsHtml = messageAttachmentsHtml(message)
    if (message.role === 'user') {
      return [
        '<div class="msg-row user" data-message-id="' + esc(message.id) + '">',
        '  <div class="user-wrap">',
        showText ? '    <div class="user-bubble' + (pending ? ' is-pending' : '') + '">' + renderUserText(message.text) + '</div>' : '',
        attachmentsHtml,
        messageFileTray(message),
        '    <div class="msg-meta' + (pending ? ' is-pending' : '') + '">' + (pending ? '发送中…' : esc(timeOnly(message.time))) + '</div>',
        '  </div>',
        '</div>',
      ].join('')
    }
    return [
      '<div class="msg-row assistant" data-message-id="' + esc(message.id) + '">',
      '  <div class="assistant-avatar" aria-hidden="true">DSH</div>',
      '  <div class="assistant-wrap">',
      showText ? '    <div class="assistant-card">' + MD.render(message.text) + '</div>' : '',
      attachmentsHtml,
      messageFileTray(message),
      '    <div class="msg-meta">' + esc(timeOnly(message.time)) + '</div>',
      '  </div>',
      '</div>',
    ].join('')
  }

  function activityDuration(ms) {
    var value = Math.max(0, Number(ms) || 0)
    if (value < 1000) return Math.round(value) + ' 毫秒'
    var seconds = value / 1000
    if (seconds < 60) return (seconds < 10 ? Math.round(seconds * 10) / 10 : Math.round(seconds)) + ' 秒'
    var minutes = Math.floor(seconds / 60)
    var rest = Math.round(seconds % 60)
    if (rest === 60) { minutes += 1; rest = 0 }
    if (minutes < 60) return minutes + ' 分 ' + String(rest).padStart(2, '0') + ' 秒'
    return Math.floor(minutes / 60) + ' 小时 ' + String(minutes % 60).padStart(2, '0') + ' 分'
  }

  function activityIcon(status) {
    if (status === 'running') return '<span class="activity-spin" aria-hidden="true"></span>'
    if (status === 'error') return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17"/></svg>'
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>'
  }

  function activityEntryHtml(entry) {
    var status = entry.status === 'running' ? 'running' : entry.status === 'error' ? 'error' : 'done'
    var timeText = status === 'running' ? '运行中' : status === 'error' ? '失败' : (entry.durationMs != null ? activityDuration(entry.durationMs) : '完成')
    var meta = []
    if (entry.name) meta.push(entry.name)
    if (entry.detail) meta.push(entry.detail)
    var html = '<li class="activity-item is-' + status + '">'
    html += '<div class="activity-line"><span class="activity-state">' + activityIcon(status) + '</span>'
    html += '<span class="activity-title">' + esc(entry.title || entry.name || '工具') + '</span>'
    html += '<span class="activity-time">' + esc(timeText) + '</span></div>'
    if (meta.length) html += '<p class="activity-detail">' + esc(meta.join(' · ')) + '</p>'
    var output = entry.output
    if (output && output.preview) {
      var firstLine = String(output.preview).split('\n').map(function (line) { return line.trim() }).find(function (line) { return line.length > 0 }) || ''
      if (firstLine) html += '<p class="activity-snippet' + (status === 'error' ? ' is-error' : '') + '">' + esc(firstLine) + '</p>'
      html += '<details class="activity-result"><summary>' + (status === 'error' ? '错误输出' : '查看输出') + ' · ' + (Number(output.lines) || 0) + ' 行' + (output.truncated ? ' · 已截断' : '') + '</summary>'
      html += '<pre>' + esc(output.preview) + '</pre></details>'
    }
    html += '</li>'
    return html
  }

  function activityHtml() {
    var detail = state.chat.detail
    var progress = detail && detail.progress
    if (!progress) return ''
    var entries = Array.isArray(progress.entries) ? progress.entries : []
    var running = Boolean(progress.running || (detail.state && detail.state.running))
    if (!entries.length && !running) return ''
    var elapsed = Number(progress.elapsedMs) || 0
    if (running && progress.startedAt) {
      var live = Date.now() - Number(progress.startedAt)
      if (isFinite(live) && live > elapsed) elapsed = live
    }
    var summary = []
    if (progress.step != null) summary.push('第 ' + progress.step + ' 步')
    var totalTools = Number(progress.totalToolCalls) || entries.length
    if (totalTools > 0) summary.push(totalTools + ' 次工具')
    if (elapsed > 0) summary.push('用时 ' + activityDuration(elapsed))
    var omitted = Number(progress.omittedEarlier) || 0
    var hasRunningEntry = entries.some(function (entry) { return entry && entry.status === 'running' })
    var html = '<div class="typing-row activity-row">'
    html += '<div class="assistant-avatar" aria-hidden="true">DSH</div>'
    html += '<details class="activity-card' + (running ? ' is-running' : '') + '"' + (running ? ' open' : '') + '>'
    html += '<summary class="activity-head">'
    html += '<span class="activity-head-icon" aria-hidden="true">' + (running ? '<span class="activity-spin"></span>' : '<svg viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h10"/></svg>') + '</span>'
    html += '<span class="activity-heading"><span class="activity-kicker">' + (running ? 'DSH 正在执行' : '本轮处理记录') + '</span><span class="activity-summary">' + esc(summary.join(' · ') || '工具调用记录') + '</span></span>'
    html += '<svg class="activity-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>'
    html += '</summary>'
    html += '<div class="activity-body">'
    if (omitted > 0) html += '<p class="activity-more">更早的 ' + omitted + ' 个工具调用未显示</p>'
    if (entries.length) {
      html += '<ol class="activity-list">'
      entries.forEach(function (entry) { if (entry) html += activityEntryHtml(entry) })
      html += '</ol>'
    }
    if (running && !hasRunningEntry) {
      html += '<div class="activity-live"><span class="typing-dots" aria-hidden="true"><i></i><i></i><i></i></span><span>模型正在思考下一步…</span></div>'
    }
    html += '</div></details></div>'
    return html
  }

  function subagentDisplayName(item) {
    return item.label || item.path || item.name || ('子智能体 ' + String(item.id || '').slice(0, 8))
  }

  function subagentNowText(item) {
    var running = Boolean(item.running)
    var progress = item.progress || null
    if (running) {
      if (progress && progress.current) {
        var current = progress.current
        var detail = current.detail || ''
        if (!detail && Array.isArray(progress.entries)) {
          var match = progress.entries.filter(function (entry) { return entry && entry.id === current.id })[0]
          if (match && match.detail) detail = match.detail
        }
        return '正在执行：' + (current.title || current.name || '工具') + (detail ? ' · ' + detail : '')
      }
      if (item.activity && item.activity.kind === 'tool') {
        return '正在使用工具：' + (item.activity.name || '工具') + (item.activity.title ? ' · ' + item.activity.title : '')
      }
      return '正在思考下一步…'
    }
    if (item.preview) return item.preview
    if (progress && Array.isArray(progress.entries) && progress.entries.length) {
      var last = progress.entries[progress.entries.length - 1]
      return (last.title || last.name || '工具') + (last.detail ? ' · ' + last.detail : '')
    }
    return ''
  }

  function subagentEntryHtml(item) {
    var running = Boolean(item.running)
    var progress = item.progress || null
    var label = subagentDisplayName(item)
    var meta = []
    if (item.name && item.name !== label) meta.push(item.name)
    else if (!item.name && item.path && item.path !== label) meta.push(item.path)
    meta.push(running ? '运行中' : '已结束')
    if (progress && progress.step != null) meta.push('第 ' + progress.step + ' 步')
    var toolCount = progress ? Number(progress.totalToolCalls) || (Array.isArray(progress.entries) ? progress.entries.length : 0) : 0
    if (toolCount > 0) meta.push(toolCount + ' 次工具')
    if (!running && item.updatedAt) meta.push('最后活动 ' + relativeTime(item.updatedAt))
    var html = '<div class="subagent-item' + (running ? ' is-running' : '') + '">'
    html += '<div class="subagent-line"><span class="activity-state" aria-hidden="true">' + activityIcon(running ? 'running' : 'done') + '</span>'
    html += '<span class="subagent-main"><span class="subagent-title">' + esc(label) + '</span><span class="subagent-meta">' + esc(meta.join(' · ')) + '</span></span></div>'
    var now = subagentNowText(item)
    if (now) html += '<p class="subagent-now' + (running ? ' is-running' : '') + '">' + esc(now) + '</p>'
    if (progress && Array.isArray(progress.entries) && progress.entries.length) {
      var entries = progress.entries.slice(-6)
      html += '<details class="activity-result subagent-activity"><summary>最近活动 · ' + entries.length + ' 条工具调用</summary>'
      html += '<ol class="activity-list">'
      entries.forEach(function (entry) { if (entry) html += activityEntryHtml(entry) })
      html += '</ol></details>'
    }
    html += '</div>'
    return html
  }

  function subagentsCardHtml() {
    var detail = state.chat.detail
    var items = detail && Array.isArray(detail.subagents) ? detail.subagents : []
    if (!items.length) return ''
    var runningCount = items.filter(function (item) { return item && item.running }).length
    var total = Number(detail.subagentsTotal) || items.length
    var brief = []
    if (runningCount > 0) brief.push(runningCount + ' 个运行中')
    var ended = items.length - runningCount
    if (ended > 0) brief.push(ended + ' 个已结束')
    if (total > items.length) brief.push('共 ' + total + ' 个')
    var icon = runningCount > 0
      ? '<span class="activity-spin"></span>'
      : '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="8" cy="8" r="2.5"/><path d="M3 19c0-3 2.2-5 5-5s5 2 5 5M16 7h5M16 12h5M16 17h3"/></svg>'
    var html = '<div class="typing-row subagents-row">'
    html += '<div class="assistant-avatar" aria-hidden="true">DSH</div>'
    html += '<details class="activity-card subagents-card' + (runningCount > 0 ? ' is-running' : '') + '"' + (runningCount > 0 ? ' open' : '') + '>'
    html += '<summary class="activity-head">'
    html += '<span class="activity-head-icon" aria-hidden="true">' + icon + '</span>'
    html += '<span class="activity-heading"><span class="activity-kicker">' + (runningCount > 0 ? '子智能体正在工作' : '子智能体最近任务') + '</span><span class="activity-summary">' + esc(brief.join(' · ') || items.length + ' 个') + '</span></span>'
    html += '<svg class="activity-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>'
    html += '</summary><div class="activity-body">'
    items.forEach(function (item) { if (item) html += subagentEntryHtml(item) })
    html += '</div></details></div>'
    return html
  }

  function typingHtml() {
    var detail = state.chat.detail
    if (!detail || !detail.state || !detail.state.running) return ''
    var activity = detail.activity || {}
    var text = activity.kind === 'tool' && activity.name ? '正在运行工具 · ' + activity.name : 'DSH 正在思考…'
    if (detail.state.queueCount > 0) text += ' · 队列 ' + detail.state.queueCount + ' 条'
    return [
      '<div class="typing-row">',
      '  <div class="assistant-avatar" aria-hidden="true">DSH</div>',
      '  <div class="typing-card"><span class="typing-dots" aria-hidden="true"><i></i><i></i><i></i></span><span>' + esc(text) + '</span></div>',
      '</div>',
    ].join('')
  }

  function buildChatHtml() {
    var detail = state.chat.detail
    if (!detail) {
      if (state.chat.error) {
        return [
          '<div class="chat-error">',
          '  <strong>这段对话暂时打不开</strong>',
          '  <p>' + esc(errorMessage(state.chat.error)) + '</p>',
          '  <button type="button" data-chat-action="retry">再试一次</button>',
          '</div>',
        ].join('')
      }
      return skeletonMessages()
    }
    var messages = Array.isArray(detail.messages) ? detail.messages : []
    var pending = state.chat.pending || []
    var running = Boolean(detail.state && detail.state.running)
    var parts = []
    if (detail.hasMore) {
      parts.push('<button type="button" class="load-older" data-chat-action="older"' + (state.chat.olderLoading ? ' disabled' : '') + '><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg>' + (state.chat.olderLoading ? '正在加载…' : '加载更早的消息') + '</button>')
    }
    if (!messages.length && !pending.length && !running) {
      parts.push([
        '<div class="chat-empty">',
        '  <div class="chat-empty-art"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5.5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H10l-4.6 3.3c-.66.47-1.4-.01-1.4-.84V7.5a2 2 0 0 1 2-2Z"/><path d="M8 10h8M8 13.2h5"/></svg></div>',
        '  <strong>这段对话还是空白</strong>',
        '  <p>在下面输入一条消息，DSH 会在电脑上继续处理。</p>',
        '</div>',
      ].join(''))
    }
    var lastDay = ''
    function addDay(ms) {
      var key = dayKey(ms)
      if (!key || key === lastDay) return
      lastDay = key
      parts.push('<div class="day-sep"><span>' + esc(dayLabel(ms)) + '</span></div>')
    }
    messages.forEach(function (message) {
      addDay(message.time)
      parts.push(messageHtml(message))
    })
    pending.forEach(function (message) {
      addDay(message.time)
      parts.push(messageHtml(message))
    })
    var progressHtml = activityHtml()
    if (progressHtml) parts.push(progressHtml)
    var subagentsHtml = subagentsCardHtml()
    if (subagentsHtml) parts.push(subagentsHtml)
    if (running && !progressHtml) parts.push(typingHtml())
    return parts.join('')
  }

  /* ---------------- voice input ---------------- */

  function speechRecognitionCtor() {
    try { return window.SpeechRecognition || window.webkitSpeechRecognition || null } catch (error) { return null }
  }

  function canUseVoiceInput() {
    if (window.DSHPocket) return typeof window.DSHPocket.startVoiceInput === 'function'
    return Boolean(speechRecognitionCtor())
  }

  function captureVoiceBase() {
    var input = elements.composerInput
    return {
      chatId: state.chat.id,
      value: input.value,
      start: input.selectionStart == null ? input.value.length : input.selectionStart,
      end: input.selectionEnd == null ? input.value.length : input.selectionEnd,
    }
  }

  function updateVoiceUi() {
    if (!elements.voiceBtn) return
    var supported = canUseVoiceInput()
    elements.voiceBtn.hidden = !supported
    elements.voiceBtn.disabled = Boolean(!supported || !state.config || !state.chat.id)
    elements.voiceBtn.classList.toggle('is-listening', Boolean(state.ui.voiceBusy))
    elements.voiceBtn.setAttribute('aria-label', state.ui.voiceBusy ? '正在听你说话，点击停止' : '语音输入')
    elements.voiceBtn.title = state.ui.voiceBusy ? '正在听你说话…' : '语音输入'
    if (elements.composerFoot) {
      elements.composerFoot.textContent = state.ui.voiceBusy
        ? '正在听你说话… 识别完成后会填入输入框，可编辑后发送'
        : '消息会直接发送到电脑上的 DSH，并由它继续处理'
    }
  }

  function autoPunctuateVoiceText(raw) {
    var text = String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim()
    if (!text || !/[\u3400-\u9fff]/.test(text)) return text
    // Native punctuation is preferred (iOS addsPunctuation / Android
    // EXTRA_ENABLE_FORMATTING). Some recognizers return raw Chinese text with
    // no punctuation at all; add conservative commas before common discourse
    // connectors and a sentence-ending mark in that single case.
    if (/[,，。.!！?？;；:：、]/.test(text)) return text
    var connectors = ['也就是说', '换句话说', '总的来说', '但是', '不过', '可是', '然而', '然后', '所以', '因此', '因为', '由于', '另外', '此外', '还有', '而且', '并且', '或者', '否则', '如果', '要是', '虽然', '尽管', '只要', '只有', '无论', '不管', '即使', '哪怕', '既然', '比如', '例如', '同时', '于是', '结果', '最后', '首先', '其次', '尤其是', '特别是']
    var pattern = new RegExp('(' + connectors.join('|') + ')', 'g')
    text = text.replace(pattern, function (word, _group, offset, full) {
      if (!offset) return word
      if (/[，。,.!！?？；;：:、\s]/.test(full.charAt(offset - 1))) return word
      return '，' + word
    })
    if (!/[。.!！?？]$/.test(text)) {
      text += /(吗|嘛|呢|么|为什么|怎么|怎么样|什么|哪里|哪个|谁|是不是|能不能|可不可以|有没有)$/.test(text) ? '？' : '。'
    }
    return text
  }

  function insertVoiceTranscript(text, base) {
    var value = autoPunctuateVoiceText(String(text == null ? '' : text))
    if (!value) {
      showToast('未识别到语音，请再试一次。')
      return
    }
    if (!base || state.route.name !== 'chat' || state.chat.id !== base.chatId) {
      showToast('已切换会话，语音内容未填入。')
      return
    }
    var input = elements.composerInput
    var current = input.value
    var same = current === base.value
    var start = same ? Math.min(base.start, current.length) : current.length
    var end = same ? Math.min(base.end, current.length) : current.length
    if (end < start) end = start
    var before = current.slice(0, start)
    var after = current.slice(end)
    var insertion = value
    if (before && !/\s$/.test(before) && /^[A-Za-z0-9]/.test(insertion)) insertion = ' ' + insertion
    if (after && !/^\s/.test(after) && /[A-Za-z0-9]$/.test(insertion)) insertion += ' '
    input.value = before + insertion + after
    var caret = before.length + insertion.length
    try { input.setSelectionRange(caret, caret) } catch (error) {}
    if (state.chat.id) {
      state.chat.drafts[state.chat.id] = input.value
      saveStored(STORAGE.drafts, state.chat.drafts)
    }
    autosizeInput()
    updateComposer()
    showToast('语音已转成文字，可编辑后发送。')
  }

  function startBrowserVoice(base) {
    var Recognition = speechRecognitionCtor()
    if (!Recognition) {
      showToast('当前浏览器不支持语音输入，请安装新版 DSH Pocket。')
      return
    }
    var recognition
    try { recognition = new Recognition() } catch (error) {
      showToast('无法启动语音输入，请稍后重试。')
      return
    }
    var text = ''
    var done = false
    state.ui.voiceBusy = true
    state.ui.voiceRecognition = recognition
    updateComposer()
    recognition.lang = (navigator.language && /^zh/i.test(navigator.language)) ? navigator.language : 'zh-CN'
    recognition.interimResults = true
    recognition.continuous = false
    recognition.maxAlternatives = 1
    function finish(errorMessage) {
      if (done) return
      done = true
      if (state.ui.voiceRecognition === recognition) state.ui.voiceRecognition = null
      state.ui.voiceBusy = false
      updateComposer()
      if (errorMessage) showToast(errorMessage)
      if (text.trim()) insertVoiceTranscript(text, base)
      else if (!errorMessage) showToast('未识别到语音，请再试一次。')
    }
    recognition.onresult = function (event) {
      var value = ''
      for (var i = 0; i < event.results.length; i++) value += event.results[i][0].transcript
      text = value
    }
    recognition.onerror = function (event) {
      var code = event && event.error ? String(event.error) : ''
      var message = code === 'not-allowed' || code === 'service-not-allowed'
        ? '没有麦克风权限，请在浏览器设置中允许后重试。'
        : code === 'no-speech' ? '没有听清，请再试一次。'
          : code === 'aborted' ? '' : '语音识别没有成功，请重试。'
      finish(message)
    }
    recognition.onend = function () {
      if (!done) finish('')
    }
    try { recognition.start() } catch (error) {
      finish('无法启动语音输入，请稍后重试。')
    }
  }

  function toggleVoiceInput() {
    if (!canUseVoiceInput()) return
    if (state.ui.voiceBusy) {
      if (state.ui.voiceRecognition) {
        try { state.ui.voiceRecognition.stop() } catch (error) {}
      }
      return
    }
    if (!state.config || !state.chat.id) return
    var base = captureVoiceBase()
    if (window.DSHPocket && typeof window.DSHPocket.startVoiceInput === 'function') {
      state.ui.voiceBusy = true
      updateComposer()
      Promise.resolve().then(function () {
        return window.DSHPocket.startVoiceInput()
      }).then(function (value) {
        state.ui.voiceBusy = false
        state.ui.voiceRecognition = null
        updateComposer()
        var text = value == null ? '' : String(value)
        if (text.trim()) insertVoiceTranscript(text, base)
        else showToast('未识别到语音，请再试一次。')
      }).catch(function () {
        state.ui.voiceBusy = false
        state.ui.voiceRecognition = null
        updateComposer()
        showToast('语音输入失败，请检查麦克风与语音识别权限后重试。')
      })
      return
    }
    startBrowserVoice(base)
  }

  function updateComposer() {
    var detail = state.chat.detail
    var running = Boolean(detail && detail.state && detail.state.running)
    elements.composerModeRow.hidden = !running
    if (running) {
      elements.modeToggle.classList.toggle('is-steer', state.chat.sendMode === 'steer')
      elements.modeToggleText.textContent = state.chat.sendMode === 'steer' ? '立即插话' : '排队发送'
      var q = detail.state.queueCount || 0
      elements.queueHint.textContent = q > 0 ? '队列 ' + q + ' 条' : '回复运行中'
    } else if (state.chat.sendMode !== 'queue') {
      state.chat.sendMode = 'queue'
    }
    var uploadDrafts = state.chat.uploadDrafts || []
    var hasReadyDraft = uploadDrafts.some(function (draft) { return draft.status === 'ready' })
    var draftBlocked = uploadDrafts.some(function (draft) { return draft.status !== 'ready' })
    var canSend = Boolean(state.config && state.chat.id && !state.chat.sendBusy && (elements.composerInput.value.trim() || hasReadyDraft) && !draftBlocked)
    elements.sendBtn.disabled = !canSend
    if (elements.attachBtn) elements.attachBtn.disabled = Boolean(!state.config || !state.chat.id || state.chat.sendBusy)
    elements.sendBtn.classList.toggle('is-loading', Boolean(state.chat.sendBusy))
    elements.sendBtn.setAttribute('aria-busy', state.chat.sendBusy ? 'true' : 'false')
    updateVoiceUi()
  }

  function renderChat() {
    elements.chatInner.innerHTML = buildChatHtml()
    state.chat.lastPendingLen = state.chat.pending.length
    renderChatHeader()
    updateComposer()
  }

  function chatIsNearBottom() {
    var scroller = elements.chatScroll
    return scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 140
  }

  function scrollChatBottom(smooth) {
    var scroller = elements.chatScroll
    try {
      if (typeof scroller.scrollTo === 'function') scroller.scrollTo({ top: scroller.scrollHeight, behavior: smooth ? 'smooth' : 'auto' })
      else scroller.scrollTop = scroller.scrollHeight
    } catch (error) { scroller.scrollTop = scroller.scrollHeight }
  }

  function prunePending() {
    var now = Date.now()
    var detail = state.chat.detail
    var before = state.chat.pending.length
    state.chat.pending = state.chat.pending.filter(function (pending) {
      var old = now - pending.sentAt
      if (old > 180000 || (state.online && old > 60000)) return false
      if (detail && Array.isArray(detail.messages)) {
        var matched = detail.messages.some(function (message) {
          return message.role === 'user' && message.text === pending.text && (message.seq == null || message.seq > pending.baselineSeq)
        })
        if (matched) return false
      }
      return true
    })
    if (!state.chat.pending.length) state.chat.awaitingSendSince = 0
    return state.chat.pending.length !== before
  }

  async function loadChat(id, options) {
    options = options || {}
    if (!state.config || state.chat.id !== id || state.route.name !== 'chat') return
    if (state.chat.detailLoading) return
    var initial = Boolean(options.initial)
    var older = Boolean(options.older)
    var before = options.before
    state.chat.detailLoading = true
    if (initial) { state.chat.loading = true; state.chat.error = null }
    try {
      var pathname = '/api/sessions/' + encodeURIComponent(id) + '?limit=140'
      if (older && before != null) pathname += '&before=' + encodeURIComponent(before)
      var result = await apiFetch(pathname, { timeout: 32000 })
      if (state.chat.id !== id || state.route.name !== 'chat') return
      var oldHeight = elements.chatScroll.scrollHeight
      var oldTop = elements.chatScroll.scrollTop
      var wasNearBottom = chatIsNearBottom()
      if (older && state.chat.detail) {
        var previous = state.chat.detail
        var combined = (result.messages || []).concat(previous.messages || [])
        var seen = {}
        var merged = []
        combined.forEach(function (message) {
          var key = message.id || (message.role + ':' + message.seq)
          if (seen[key]) return
          seen[key] = true
          merged.push(message)
        })
        merged.sort(function (a, b) {
          var left = a.seq == null ? Number.MAX_SAFE_INTEGER : a.seq
          var right = b.seq == null ? Number.MAX_SAFE_INTEGER : b.seq
          return left - right
        })
        state.chat.detail = Object.assign({}, previous, result, {
          messages: merged,
          session: previous.session,
          progress: previous.progress || null,
          activity: previous.activity || null,
          subagents: previous.subagents || [],
          subagentsRunning: previous.subagentsRunning || 0,
          subagentsTotal: previous.subagentsTotal || 0,
          hasMore: Boolean(result.hasMore),
          nextBefore: result.nextBefore == null ? null : result.nextBefore,
        })
      } else {
        state.chat.detail = result
      }
      state.chat.loading = false
      state.chat.error = null
      state.chat.lastFetch = Date.now()
      prunePending()
      var signature = chatSignature()
      var pendingChanged = state.chat.pending.length !== state.chat.lastPendingLen
      if (signature !== state.chat.signature || pendingChanged || older || initial) {
        state.chat.signature = signature
        renderChat()
        if (older) {
          requestAnimationFrame(function () {
            elements.chatScroll.scrollTop = oldTop + (elements.chatScroll.scrollHeight - oldHeight)
          })
        } else if (initial || wasNearBottom || state.chat.pending.length) {
          requestAnimationFrame(function () { scrollChatBottom(false) })
        }
      } else {
        renderChatHeader()
        updateComposer()
      }
    } catch (error) {
      if (error && error.code === 'UNAUTHORIZED') return
      if (state.chat.id !== id) return
      state.chat.error = error
      state.chat.loading = false
      if (!state.chat.detail) {
        state.chat.signature = ''
        renderChatHeader()
        renderChat()
      } else {
        renderChatHeader()
        updateConnectionUi()
      }
      if (older) showToast(errorMessage(error))
    } finally {
      if (state.chat.id === id) {
        state.chat.detailLoading = false
        state.chat.olderLoading = false
      }
    }
  }

  async function loadOlderMessages() {
    var detail = state.chat.detail
    if (!detail || state.chat.olderLoading || !detail.hasMore || !state.chat.id) return
    if (detail.nextBefore == null) { showToast('没有更早的消息了。'); return }
    state.chat.olderLoading = true
    renderChat()
    var before = detail.nextBefore
    await loadChat(state.chat.id, { older: true, before: before })
  }

  async function sendMessage() {
    var chat = state.chat
    if (!state.config || !chat.id || chat.sendBusy) return
    var text = elements.composerInput.value
    var allDrafts = chat.uploadDrafts || []
    if (allDrafts.some(function (draft) { return draft.status !== 'ready' })) {
      showToast(allDrafts.some(function (draft) { return draft.status === 'error' }) ? '有附件上传失败，请重试或移除后再发送。' : '附件还在上传，请稍等。')
      return
    }
    var sentDrafts = allDrafts.filter(function (draft) { return draft.status === 'ready' })
    if (!text.trim() && !sentDrafts.length) return
    var id = chat.id
    var mode = chat.sendMode === 'steer' ? 'steer' : 'queue'
    var requestId = randomId()
    var baselineSeq = -1
    if (chat.detail && Array.isArray(chat.detail.messages)) {
      chat.detail.messages.forEach(function (message) { if (typeof message.seq === 'number' && message.seq > baselineSeq) baselineSeq = message.seq })
    }
    var pendingAttachments = sentDrafts.map(function (draft) {
      return {
        type: draft.isImage ? 'image' : 'file',
        pending: true,
        name: draft.name,
        bytes: draft.size,
        mediaType: draft.mediaType || '',
        kind: draft.isImage ? 'image' : (draft.kind || fileKindForName(draft.name)),
      }
    })
    var pending = {
      id: 'local-' + requestId,
      role: 'user',
      text: text.trim() || visualAttachmentText(sentDrafts),
      hasText: Boolean(text.trim()),
      attachments: pendingAttachments,
      time: Date.now(),
      sentAt: Date.now(),
      pending: true,
      requestId: requestId,
      baselineSeq: baselineSeq,
    }
    chat.sendBusy = true
    chat.uploadDrafts = allDrafts.filter(function (draft) { return sentDrafts.indexOf(draft) < 0 })
    chat.uploadInFlight = (chat.uploadInFlight || []).concat(sentDrafts)
    chat.pending.push(pending)
    chat.awaitingSendSince = Date.now()
    elements.composerInput.value = ''
    delete chat.drafts[id]
    saveStored(STORAGE.drafts, chat.drafts)
    autosizeInput()
    renderComposerAttachments()
    renderChat()
    scrollChatBottom(true)
    var clearInFlight = function () {
      chat.uploadInFlight = (chat.uploadInFlight || []).filter(function (draft) { return sentDrafts.indexOf(draft) < 0 })
    }
    try {
      await apiFetch('/api/sessions/' + encodeURIComponent(id) + '/messages', {
        method: 'POST', timeout: 26000,
        body: { text: text, mode: mode, requestId: requestId, clientTimeZone: timeZoneGuess(), receipts: sentDrafts.map(function (draft) { return draft.receiptId }) },
      })
      clearInFlight()
      sentDrafts.forEach(revokeDraftPreview)
      if (chat.id === id) {
        chat.sendBusy = false
        updateComposer()
        chat.lastFetch = 0
        refreshSessions({ silent: true })
        setTimeout(function () {
          if (state.route.name === 'chat' && state.chat.id === id) loadChat(id, { silent: true })
        }, 260)
      }
    } catch (error) {
      if (error && error.code === 'UNAUTHORIZED') return
      clearInFlight()
      if (chat.id === id) {
        chat.sendBusy = false
        chat.pending = chat.pending.filter(function (item) { return item.requestId !== requestId })
        var restored = sentDrafts.filter(function (draft) { return (chat.uploadDrafts || []).indexOf(draft) < 0 })
        chat.uploadDrafts = restored.concat(chat.uploadDrafts || [])
        var current = elements.composerInput.value
        elements.composerInput.value = current ? text + '\n' + current : text
        chat.drafts[id] = elements.composerInput.value
        saveStored(STORAGE.drafts, chat.drafts)
        autosizeInput()
        renderComposerAttachments()
        renderChat()
        updateComposer()
        showToast(errorMessage(error) + ' 内容已放回输入框。')
      }
    }
  }

  async function stopCurrentRun() {
    var chat = state.chat
    if (!state.config || !chat.id) return
    if (!window.confirm('停止 DSH 当前这轮回复吗？\n已经发送的消息不会撤回。')) return
    elements.stopBtn.disabled = true
    elements.stopBtn.textContent = '停止中…'
    try {
      await apiFetch('/api/sessions/' + encodeURIComponent(chat.id) + '/cancel', { method: 'POST', body: {}, timeout: 12000 })
      showToast('已请求停止当前回复。')
      chat.lastFetch = 0
      setTimeout(function () {
        if (state.route.name === 'chat' && state.chat.id === chat.id) loadChat(chat.id, { silent: true })
      }, 400)
    } catch (error) {
      if (error && error.code !== 'UNAUTHORIZED') showToast(errorMessage(error))
    } finally {
      elements.stopBtn.disabled = false
      elements.stopBtn.textContent = '停止'
    }
  }

  function autosizeInput() {
    var input = elements.composerInput
    if (!input) return
    input.style.height = 'auto'
    var next = Math.min(132, input.scrollHeight || 44)
    input.style.height = Math.max(43, next) + 'px'
    input.style.overflowY = next >= 132 ? 'auto' : 'hidden'
  }

  async function copyText(text) {
    try {
      if (window.DSHPocket && typeof window.DSHPocket.copyText === 'function') {
        var nativeResult = window.DSHPocket.copyText(String(text))
        if (nativeResult && typeof nativeResult.then === 'function') nativeResult = await nativeResult
        if (nativeResult !== false) return true
      }
    } catch (error) {}
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(String(text))
        return true
      }
    } catch (error) {}
    try {
      var area = document.createElement('textarea')
      area.value = String(text)
      area.setAttribute('readonly', '')
      area.style.position = 'fixed'
      area.style.left = '-9999px'
      area.style.top = '0'
      document.body.appendChild(area)
      area.select()
      var ok = document.execCommand('copy')
      area.remove()
      return ok
    } catch (error) { return false }
  }

  /* ---------------- routing, boot, events ---------------- */

  function routeFromLocation() {
    var hash = window.location.hash || ''
    if (hash.indexOf('#/session/') === 0) {
      if (!state.config) { showConnect({}); return }
      var id = ''
      try { id = decodeURIComponent(hash.slice('#/session/'.length)) } catch (error) { id = '' }
      if (!id) { openList({}); return }
      if (state.route.name === 'chat' && state.chat.id === id) return
      state.chat.fromList = true
      openChat(id, { fromHistory: true })
    } else {
      if (!state.config) return
      if (state.route.name !== 'list') openList({})
    }
  }

  function tick() {
    if (document.visibilityState && document.visibilityState !== 'visible') return
    if (!state.config) return
    var now = Date.now()
    if (supportsPermissions() && now - (state.approvalsAt || 0) > (state.sse.connected ? 15000 : 4000)) refreshApprovals()
    if (supportsQuestions() && now - (state.questionsAt || 0) > (state.sse.connected ? 15000 : 4000)) refreshQuestions()
    if (state.route.name === 'list') {
      if (!state.sessionsFetchPromise) {
        var listIdle = state.sse.connected ? 14000 : 6000
        if (now - (state.sessionsAt || 0) > listIdle) refreshSessions({ silent: true })
      }
    } else if (state.route.name === 'chat' && state.chat.id && !state.chat.detailLoading) {
      var pendingChanged = prunePending()
      if (pendingChanged) {
        var near = chatIsNearBottom()
        renderChat()
        if (near) scrollChatBottom(false)
      }
      var currentDetail = state.chat.detail
      var running = Boolean(currentDetail && (
        (currentDetail.state && currentDetail.state.running)
        || (currentDetail.progress && currentDetail.progress.running)
        || (Array.isArray(currentDetail.subagents) && currentDetail.subagents.some(function (item) { return item && item.running }))
      ))
      var hasPending = state.chat.pending.length > 0
      var idle = (running || hasPending) ? (state.sse.connected ? 3500 : 1800) : (state.sse.connected ? 15000 : 7000)
      if (now - (state.chat.lastFetch || 0) > idle) loadChat(state.chat.id, { silent: true })
    }
  }

  function handleBack() {
    if (state.file.open) { closeFileViewer(); return true }
    if (state.ui.sheet) { closeSheet(); return true }
    if (state.route.name === 'chat') { chatBack(); return true }
    return false
  }

  function bindEvents() {
    elements.connectForm.addEventListener('submit', onConnectSubmit)
    var pairCodeComposing = false
    function formatPairCodeField() {
      if (pairCodeComposing) return
      var formatted = formatCode(elements.pairCodeInput.value)
      if (elements.pairCodeInput.value !== formatted) elements.pairCodeInput.value = formatted
    }
    // Never rewrite value during input/IME composition: iOS/Android keyboards can
    // replay the committed text when the field is mutated mid-composition, which
    // showed up as one key press producing two letters. Normalize on blur and
    // after composition ends; submit still uses normalizeCode().
    elements.pairCodeInput.addEventListener('compositionstart', function () {
      pairCodeComposing = true
    })
    elements.pairCodeInput.addEventListener('compositionend', function () {
      pairCodeComposing = false
      formatPairCodeField()
    })
    elements.pairCodeInput.addEventListener('blur', formatPairCodeField)
    elements.scanCodeBtn.addEventListener('click', startPairingScan)
    elements.importLinkBtn.addEventListener('click', importFromClipboard)
    elements.settingsBtn.addEventListener('click', function () { openSheet('settings') })
    elements.settingsCloseBtn.addEventListener('click', function () { closeSheet() })
    elements.newSessionBtn.addEventListener('click', function () { openSheet('new') })
    elements.newSheetCloseBtn.addEventListener('click', function () { closeSheet() })
    elements.newCancelBtn.addEventListener('click', function () { closeSheet() })
    elements.sheetBackdrop.addEventListener('click', function () { closeSheet() })
    elements.permissionChip.addEventListener('click', openPermissionSheet)
    elements.quotaRefreshBtn.addEventListener('click', function () { refreshQuota() })
    elements.modelChip.addEventListener('click', openModelSheet)
    elements.effortChip.addEventListener('click', openEffortSheet)
    elements.modelSheetCloseBtn.addEventListener('click', function () { closeSheet() })
    elements.effortSheetCloseBtn.addEventListener('click', function () { closeSheet() })
    elements.modelOptions.addEventListener('click', function (event) {
      var option = event.target.closest('[data-model-provider]')
      if (option) {
        chooseModel(option.dataset.modelProvider, option.dataset.modelId)
        return
      }
      var retry = event.target.closest('[data-model-action="retry"]')
      if (retry) loadModelCatalog()
    })
    elements.effortOptions.addEventListener('click', function (event) {
      var option = event.target.closest('[data-effort-id]')
      if (option) chooseEffort(option.dataset.effortId)
    })
    elements.permissionSheetCloseBtn.addEventListener('click', function () { closeSheet() })
    elements.permissionOptions.addEventListener('click', function (event) {
      var option = event.target.closest('[data-permission-preset]')
      if (option) {
        choosePermissionPreset(option.dataset.permissionPreset)
        return
      }
      var retry = event.target.closest('[data-permission-action="retry"]')
      if (retry) preparePermissionSheet()
    })
    elements.permissionConfirmCancel.addEventListener('click', function () {
      state.permissions.pendingPreset = null
      elements.permissionAck.checked = false
      renderPermissionSheet()
    })
    elements.permissionAck.addEventListener('change', function () {
      elements.permissionConfirmEnable.disabled = Boolean(state.permissions.busy || !elements.permissionAck.checked)
    })
    elements.permissionConfirmEnable.addEventListener('click', function () {
      if (state.permissions.busy || !elements.permissionAck.checked) return
      var preset = state.permissions.pendingPreset
      if (preset) setPermissionPreset(preset)
    })
    elements.approvalAllowBtn.addEventListener('click', function () { submitApproval('allow') })
    elements.approvalRejectBtn.addEventListener('click', function () { submitApproval('reject') })
    elements.approvalListBanner.addEventListener('click', function () {
      var first = sortedApprovals()[0]
      if (first && first.sessionId) openChat(first.sessionId)
    })
    elements.questionListBanner.addEventListener('click', function () {
      var first = sortedQuestions()[0]
      if (first && first.sessionId) openChat(first.sessionId)
    })
    elements.questionList.addEventListener('click', function (event) {
      var option = event.target.closest('[data-question-index]')
      if (!option) return
      toggleQuestionOption(Number(option.dataset.questionIndex), Number(option.dataset.optionIndex))
    })
    elements.questionList.addEventListener('input', function (event) {
      var input = event.target.closest('[data-question-custom]')
      if (!input) return
      var active = activeQuestionForChat()
      if (!active) return
      var qi = Number(input.dataset.questionCustom)
      var q = active.questions[qi]
      if (!q) return
      ensureQuestionDraft(active)
      state.questionDraft.answers[q.id].custom = input.value
    })
    elements.questionSubmitBtn.addEventListener('click', submitQuestionAnswer)
    elements.newProjectList.addEventListener('click', function (event) {
      var option = event.target.closest('[data-cwd]')
      if (!option || state.ui.newBusy) return
      state.ui.newCwd = option.dataset.cwd || ''
      renderProjects()
    })
    elements.newCreateBtn.addEventListener('click', createNewSession)
    elements.disconnectBtn.addEventListener('click', disconnectPhone)
    elements.fileViewerCloseBtn.addEventListener('click', closeFileViewer)
    elements.fileViewerDownloadBtn.addEventListener('click', downloadCurrentFile)
    elements.fileViewerBody.addEventListener('click', function (event) {
      var action = event.target.closest('[data-file-action]')
      if (action && action.dataset.fileAction === 'retry' && state.file.ref) openFileViewer(state.file.ref, state.file.trigger)
    })
    elements.themeControl.addEventListener('click', function (event) {
      var option = event.target.closest('[data-theme-preference]')
      if (!option) return
      state.themePreference = normalizeThemePreference(option.dataset.themePreference)
      saveStored(STORAGE.theme, state.themePreference)
      applyTheme()
    })
    elements.refreshListBtn.addEventListener('click', manualRefreshList)
    elements.listBannerBtn.addEventListener('click', function () {
      if (!state.config) return
      refreshSessions({ silent: true })
      showToast('正在重新连接电脑…')
    })
    elements.chatBannerBtn.addEventListener('click', function () {
      if (state.config && state.chat.id) loadChat(state.chat.id, { silent: true })
    })
    elements.searchInput.addEventListener('input', function () {
      if (elements.searchInput.value.trim() && elements.searchInput.value !== state.query) resetWorkspaceCollapse()
      state.query = elements.searchInput.value
      renderList()
    })
    elements.clearSearchBtn.addEventListener('click', function () {
      state.query = ''
      elements.searchInput.value = ''
      renderList()
      elements.searchInput.focus()
    })
    elements.filterRow.addEventListener('click', function (event) {
      var chip = event.target.closest('.filter-chip')
      if (!chip) return
      var nextFilter = chip.dataset.filter === 'running' ? 'running' : 'all'
      if (nextFilter === 'running' && state.filter !== 'running') resetWorkspaceCollapse()
      state.filter = nextFilter
      renderList()
    })
    elements.sessionList.addEventListener('click', function (event) {
      var workspaceToggle = event.target.closest('[data-workspace-toggle]')
      if (workspaceToggle) {
        var key = workspaceToggle.dataset.workspaceToggle || ''
        if (!key) return
        if (state.collapsedWorkspaces[key]) delete state.collapsedWorkspaces[key]
        else state.collapsedWorkspaces[key] = true
        saveStored(STORAGE.collapsedWorkspaces, state.collapsedWorkspaces)
        renderList()
        return
      }
      var card = event.target.closest('[data-session-id]')
      if (card) {
        if (window.history && window.history.pushState) window.history.pushState({ dshpocket: true }, '', '#/session/' + encodeURIComponent(card.dataset.sessionId))
        state.chat.fromList = true
        openChat(card.dataset.sessionId, { fromHistory: true })
        return
      }
      var action = event.target.closest('[data-list-action]')
      if (!action) return
      if (action.dataset.listAction === 'retry') refreshSessions({ silent: true })
      else if (action.dataset.listAction === 'new') openSheet('new')
      else if (action.dataset.listAction === 'clear') {
        state.filter = 'all'
        state.query = ''
        elements.searchInput.value = ''
        renderList()
      }
    })
    elements.chatBackBtn.addEventListener('click', chatBack)
    elements.chatRefreshBtn.addEventListener('click', function () {
      if (!state.chat.id) return
      elements.chatRefreshBtn.classList.add('is-spinning')
      loadChat(state.chat.id, { silent: true }).finally(function () { elements.chatRefreshBtn.classList.remove('is-spinning') })
    })
    elements.stopBtn.addEventListener('click', stopCurrentRun)
    elements.modeToggle.addEventListener('click', function () {
      state.chat.sendMode = state.chat.sendMode === 'steer' ? 'queue' : 'steer'
      updateComposer()
    })
    elements.attachBtn.addEventListener('click', function () {
      if (!state.config || !state.chat.id || state.chat.sendBusy) return
      elements.fileInput.click()
    })
    elements.voiceBtn.addEventListener('click', toggleVoiceInput)
    elements.fileInput.addEventListener('change', onAttachmentFileInputChange)
    elements.composerAttachments.addEventListener('click', function (event) {
      var remove = event.target.closest('[data-draft-remove]')
      if (remove) {
        removeUploadDraft(remove.dataset.draftRemove)
        return
      }
      var retry = event.target.closest('[data-draft-retry]')
      if (retry) retryUploadDraft(retry.dataset.draftRetry)
    })
    elements.composerInput.addEventListener('input', function () {
      if (state.chat.id) {
        state.chat.drafts[state.chat.id] = elements.composerInput.value
        saveStored(STORAGE.drafts, state.chat.drafts)
      }
      autosizeInput()
      updateComposer()
    })
    elements.composerInput.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        var finePointer = !window.matchMedia || window.matchMedia('(pointer: fine)').matches
        if (finePointer) {
          event.preventDefault()
          if (!elements.sendBtn.disabled) sendMessage()
        }
      }
    })
    elements.sendBtn.addEventListener('click', sendMessage)
    elements.chatInner.addEventListener('click', function (event) {
      var attachmentButton = event.target.closest('.attachment-image-button, .file-chip[data-attachment-index]')
      if (attachmentButton) {
        var attachmentRow = attachmentButton.closest('[data-message-id]')
        var attachmentMessageId = attachmentRow && attachmentRow.dataset.messageId
        var attachmentMessage = ((state.chat.detail && state.chat.detail.messages) || []).filter(function (item) { return item.id === attachmentMessageId })[0]
        var attachment = attachmentMessage && attachmentMessage.attachments && attachmentMessage.attachments[Number(attachmentButton.dataset.attachmentIndex)]
        if (attachment) openFileViewer(attachmentViewRef(attachment), attachmentButton)
        return
      }
      var fileChip = event.target.closest('.file-chip')
      if (fileChip) {
        var row = fileChip.closest('[data-message-id]')
        var messageId = row && row.dataset.messageId
        var message = ((state.chat.detail && state.chat.detail.messages) || []).filter(function (item) { return item.id === messageId })[0]
        var ref = message && message.fileRefs && message.fileRefs[Number(fileChip.dataset.fileIndex)]
        if (ref) openFileViewer(ref, fileChip)
        return
      }
      var copyButton = event.target.closest('[data-copy-code]')
      if (copyButton) {
        var block = copyButton.closest('.code-block')
        var code = block ? block.querySelector('pre code') : null
        if (code) {
          copyText(code.textContent || '').then(function (ok) { showToast(ok ? '代码已复制' : '复制失败，请长按代码手动复制') })
        }
        return
      }
      var action = event.target.closest('[data-chat-action]')
      if (!action) return
      if (action.dataset.chatAction === 'older') loadOlderMessages()
      else if (action.dataset.chatAction === 'retry' && state.chat.id) loadChat(state.chat.id, { initial: true })
    })
    window.addEventListener('popstate', routeFromLocation)
    window.addEventListener('hashchange', routeFromLocation)
    if (themeMedia) {
      var onSystemThemeChange = function () {
        if (state.themePreference === 'system') applyTheme()
      }
      if (themeMedia.addEventListener) themeMedia.addEventListener('change', onSystemThemeChange)
      else if (themeMedia.addListener) themeMedia.addListener(onSystemThemeChange)
    }
    window.addEventListener('focus', function () {
      if (!state.config) return
      if (state.route.name === 'list') refreshSessions({ silent: true })
      else if (state.route.name === 'chat' && state.chat.id) loadChat(state.chat.id, { silent: true })
    })
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState !== 'visible' || !state.config) return
      if (!state.sse.connected) startEvents()
      if (state.route.name === 'list') refreshSessions({ silent: true })
      else if (state.route.name === 'chat' && state.chat.id) loadChat(state.chat.id, { silent: true })
    })
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') {
        if (state.file.open) { closeFileViewer(); return }
        if (state.ui.sheet) closeSheet()
      }
    })
  }

  async function boot() {
    setupElements()
    bindEvents()
    applyTheme()
    window.__dshPocketDeliverPairLink = handlePairLink
    window.__dshPocketHandleBack = handleBack
    tickHandle = setInterval(tick, 1000)

    var hash = window.location.hash || ''
    var webPairCode = ''
    if ((window.location.protocol === 'http:' || window.location.protocol === 'https:') && hash.indexOf('#pair=') === 0) {
      try { webPairCode = normalizeCode(decodeURIComponent(hash.slice(6))) } catch (error) { webPairCode = '' }
      if (window.history && window.history.replaceState) window.history.replaceState(null, '', window.location.pathname + window.location.search)
      hash = ''
    }

    if (webPairCode) {
      var origin = currentBaseUrl()
      if (!origin) {
        showConnect({})
        return
      }
      showConnect({ baseUrl: origin, code: formatCode(webPairCode) })
      await attemptPair(origin, webPairCode)
      return
    }

    if (state.config) {
      startEvents()
      if (hash.indexOf('#/session/') === 0) {
        var id = ''
        try { id = decodeURIComponent(hash.slice('#/session/'.length)) } catch (error) { id = '' }
        if (id) {
          state.chat.fromList = false
          openChat(id, { replaceHistory: true })
        } else {
          if (window.history && window.history.replaceState) window.history.replaceState(null, '', '#/sessions')
          openList({})
        }
      } else {
        if (window.history && window.history.replaceState) window.history.replaceState(null, '', '#/sessions')
        openList({})
      }
    } else {
      if (window.history && window.history.replaceState) window.history.replaceState(null, '', window.location.pathname + window.location.search)
      showConnect({})
    }
  }

  boot().catch(function (error) {
    if (elements.boot) {
      elements.boot.querySelector('#bootText').textContent = '启动时出了点问题：' + errorMessage(error)
    }
  })
})()
