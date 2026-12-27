(() => {
  'use strict'

  const $ = (selector) => document.querySelector(selector)
  const state = {
    info: null,
    payload: null,
    urls: [],
    selectedUrl: '',
    mode: 'app',
    devices: [],
    timer: null,
    poll: null,
    refreshing: false,
  }
  const elements = {
    badge: $('#bridgeBadge'),
    noLan: $('#noLanNotice'),
    urlSelect: $('#urlSelect'),
    qrBox: $('#qrBox'),
    qrFrame: $('#qrFrame'),
    qrExpired: $('#qrExpired'),
    qrCaption: $('#qrCaption'),
    pairCode: $('#pairCode'),
    countdown: $('#countdown'),
    refreshCode: $('#refreshCode'),
    pairLink: $('#pairLink'),
    linkLabel: $('#linkLabel'),
    copyLink: $('#copyLink'),
    deviceList: $('#deviceList'),
    serverName: $('#serverName'),
    dshVersion: $('#dshVersion'),
    stateDir: $('#stateDir'),
    bridgeVersion: $('#bridgeVersion'),
    howtoStepTwo: $('#howtoStepTwo'),
    remoteNote: $('#remoteNote'),
    toast: $('#toast'),
    tabs: [...document.querySelectorAll('.mode-tab')],
  }

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]))
  }

  function toast(message) {
    elements.toast.textContent = message
    elements.toast.classList.add('is-visible')
    clearTimeout(toast.timer)
    toast.timer = setTimeout(() => elements.toast.classList.remove('is-visible'), 2200)
  }

  async function api(path, options = {}) {
    const init = { method: options.method || 'GET', headers: { ...(options.headers || {}) }, cache: 'no-store' }
    if (options.body !== undefined) {
      init.headers['Content-Type'] = 'application/json'
      init.body = JSON.stringify(options.body)
    }
    if (init.method !== 'GET') init.headers['X-DSHP-Admin'] = '1'
    const response = await fetch(path, init)
    let data = null
    try { data = await response.json() } catch {}
    if (!response.ok) {
      const error = new Error(data?.message || `请求失败（${response.status}）`)
      error.status = response.status
      throw error
    }
    return data
  }

  function setBadge(online) {
    elements.badge.classList.toggle('is-offline', !online)
    elements.badge.querySelector('span').textContent = online ? '桥接在线' : '桥接未连接'
  }

  function formatTime(value) {
    if (!value) return '尚未连接'
    const delta = Math.max(0, Date.now() - Number(value))
    if (delta < 60_000) return '刚刚活跃'
    if (delta < 3_600_000) return `${Math.floor(delta / 60_000)} 分钟前活跃`
    if (delta < 86_400_000) return `${Math.floor(delta / 3_600_000)} 小时前活跃`
    return `${Math.floor(delta / 86_400_000)} 天前活跃`
  }

  function selectedEntry() {
    return state.urls.find((entry) => entry.url === state.selectedUrl) || state.urls[0] || null
  }

  function modeValue(entry) {
    return state.mode === 'web' ? entry.webLink : entry.appLink
  }

  function renderQr() {
    const entry = selectedEntry()
    if (!entry) {
      elements.qrBox.innerHTML = '<div class="qr-placeholder">连接局域网后<br>这里会出现配对二维码</div>'
      elements.pairLink.textContent = '未检测到可用的局域网地址'
      return
    }
    const value = modeValue(entry)
    try {
      const qr = qrcode(0, 'M')
      qr.addData(value, 'Byte')
      qr.make()
      elements.qrBox.innerHTML = qr.createSvgTag({ cellSize: 8, margin: 2, scalable: true })
    } catch (error) {
      elements.qrBox.innerHTML = '<div class="qr-placeholder">二维码生成失败，请复制下方链接</div>'
    }
    elements.pairLink.textContent = value
    elements.qrCaption.textContent = state.mode === 'web'
      ? '用手机相机或浏览器扫描，直接打开手机版并配对'
      : '用手机相机扫描，打开 DSH Pocket App 并配对'
    elements.linkLabel.textContent = state.mode === 'web' ? '手机浏览器配对链接' : 'App 深链配对链接'
  }

  function renderUrls() {
    elements.urlSelect.innerHTML = ''
    for (const entry of state.urls) {
      const option = document.createElement('option')
      option.value = entry.url
      option.textContent = entry.label || entry.url.replace(/^https?:\/\//, '')
      elements.urlSelect.append(option)
    }
    if (state.selectedUrl && state.urls.some((entry) => entry.url === state.selectedUrl)) {
      elements.urlSelect.value = state.selectedUrl
    } else {
      state.selectedUrl = state.urls[0]?.url || ''
    }
    elements.noLan.hidden = state.urls.length > 0
    elements.urlSelect.disabled = state.urls.length === 0
    elements.refreshCode.disabled = state.urls.length === 0
    elements.copyLink.disabled = state.urls.length === 0
    var remote = state.urls.filter(function (entry) { return entry.public })[0]
    if (elements.remoteNote) {
      elements.remoteNote.hidden = false
      if (remote && !remote.insecure) {
        elements.remoteNote.className = 'remote-note is-good'
        elements.remoteNote.textContent = '公网入口已启用：走 HTTPS 远程访问，手机不在同一 Wi-Fi 也能连接。'
      } else if (remote) {
        elements.remoteNote.className = 'remote-note is-warn'
        elements.remoteNote.textContent = '公网入口目前是明文 HTTP：只适用于可信私网。FRP 公网访问请配置 HTTPS 证书（https2http）。'
      } else {
        elements.remoteNote.className = 'remote-note is-muted'
        elements.remoteNote.textContent = '尚未配置公网入口。请在电脑上运行 tools\\set-public-url.ps1 写入 FRP 的 HTTPS 域名，然后刷新本页；外网使用时请选择“公网”地址。'
      }
    }
  }

  function renderCode() {
    const payload = state.payload
    if (!payload) return
    elements.pairCode.textContent = payload.code || '••••-••••'
    elements.qrExpired.hidden = true
    elements.qrFrame.style.opacity = '1'
    state.urls = payload.urls || []
    if (!state.urls.some((entry) => entry.url === state.selectedUrl)) state.selectedUrl = state.urls[0]?.url || ''
    renderUrls()
    renderQr()
    updateCountdown()
  }

  function updateCountdown() {
    if (!state.payload) return
    const remaining = Math.max(0, Number(state.payload.expiresAt) - Date.now())
    if (remaining <= 0) {
      elements.countdown.textContent = '配对码即将更新…'
      elements.qrExpired.hidden = false
      return
    }
    const total = Math.ceil(remaining / 1000)
    const mm = String(Math.floor(total / 60)).padStart(2, '0')
    const ss = String(total % 60).padStart(2, '0')
    elements.countdown.textContent = `有效期内 · ${mm}:${ss} 后失效`
  }

  function renderDevices() {
    const devices = state.devices
    if (!devices.length) {
      elements.deviceList.innerHTML = [
        '<div class="empty-devices">',
        '  <div class="empty-orbit" aria-hidden="true"><span></span></div>',
        '  <strong>还没有设备</strong>',
        '  <p>用手机完成左侧的配对后，它会出现在这里。</p>',
        '</div>',
      ].join('')
      return
    }
    elements.deviceList.innerHTML = devices.map((device) => [
      '<div class="device-row">',
      '  <div class="device-glyph" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="6" y="2.8" width="12" height="18.4" rx="3"/><path d="M10.5 18.3h3"/></svg></div>',
      '  <div class="device-copy">',
      `    <div class="device-name"><span>${escapeHtml(device.name)}</span><i class="${device.connected ? 'is-online' : ''}" title="${device.connected ? '在线' : '离线'}"></i></div>`,
      `    <div class="device-meta">${device.connected ? '当前在线' : '离线'} · ${escapeHtml(formatTime(device.lastSeenAt))}</div>`,
      '  </div>',
      `  <button type="button" class="revoke-button" data-revoke="${escapeHtml(device.id)}">移除</button>`,
      '</div>',
    ].join('')).join('')
  }

  async function refreshPairCode(force = false) {
    if (state.refreshing) return
    state.refreshing = true
    try {
      const payload = await api('/api/admin/pair-code', { method: 'POST', body: { force } })
      state.payload = payload
      renderCode()
      setBadge(true)
    } catch (error) {
      setBadge(false)
      if (force) toast(error.message)
    } finally {
      state.refreshing = false
    }
  }

  async function refreshDevices() {
    try {
      const result = await api('/api/admin/devices')
      state.devices = result.devices || []
      renderDevices()
    } catch {
      setBadge(false)
    }
  }

  async function revoke(id) {
    const device = state.devices.find((item) => item.id === id)
    if (!device) return
    if (!window.confirm(`移除“${device.name}”吗？\n移除后这部手机需要重新配对才能继续使用。`)) return
    try {
      await api('/api/admin/revoke', { method: 'POST', body: { deviceId: id } })
      toast(`已移除 ${device.name}`)
      await refreshDevices()
    } catch (error) {
      toast(error.message)
    }
  }

  async function copyLink() {
    const entry = selectedEntry()
    if (!entry) return
    const text = modeValue(entry)
    try {
      await navigator.clipboard.writeText(text)
      toast('配对链接已复制')
    } catch {
      const selection = window.getSelection()
      const range = document.createRange()
      range.selectNodeContents(elements.pairLink)
      selection.removeAllRanges()
      selection.addRange(range)
      try {
        document.execCommand('copy')
        toast('配对链接已复制')
      } catch {
        toast('复制失败，请手动选择上方链接')
      }
    }
  }

  function bindEvents() {
    elements.urlSelect.addEventListener('change', () => {
      state.selectedUrl = elements.urlSelect.value
      renderQr()
    })
    elements.tabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        state.mode = tab.dataset.mode === 'web' ? 'web' : 'app'
        elements.tabs.forEach((item) => {
          const active = item === tab
          item.classList.toggle('is-active', active)
          item.setAttribute('aria-selected', active ? 'true' : 'false')
        })
        elements.howtoStepTwo.textContent = state.mode === 'web'
          ? '用手机扫描二维码，或打开 DSH Pocket 手机版页面，手机会自动完成配对。'
          : '用手机相机扫描二维码打开 App，或在 App 中填入电脑地址和配对码。'
        renderQr()
      })
    })
    elements.refreshCode.addEventListener('click', () => {
      elements.qrExpired.hidden = false
      refreshPairCode(true)
      refreshDevices()
    })
    elements.copyLink.addEventListener('click', copyLink)
    elements.deviceList.addEventListener('click', (event) => {
      const button = event.target.closest('[data-revoke]')
      if (button) revoke(button.dataset.revoke)
    })
  }

  async function init() {
    bindEvents()
    try {
      state.info = await api('/api/admin/info')
      elements.serverName.textContent = state.info.server?.name || '—'
      elements.dshVersion.textContent = state.info.server?.dshVersion ? `v${state.info.server.dshVersion}` : '—'
      elements.stateDir.textContent = state.info.stateDir || '—'
      elements.bridgeVersion.textContent = state.info.server?.bridgeVersion || '1.2.12'
      setBadge(true)
    } catch (error) {
      setBadge(false)
    }
    await refreshPairCode(false)
    await refreshDevices()
    state.timer = setInterval(updateCountdown, 1000)
    state.poll = setInterval(async () => {
      if (document.visibilityState !== 'visible') return
      await refreshPairCode(false)
      await refreshDevices()
    }, 2200)
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      refreshPairCode(false)
      refreshDevices()
    }
  })
  window.addEventListener('focus', () => {
    refreshDevices()
  })
  init()
})()
