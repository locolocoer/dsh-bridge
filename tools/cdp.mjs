import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)) }

async function pollJson(url, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs
  let lastError
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url)
      if (response.ok) return await response.json()
    } catch (error) { lastError = error }
    await sleep(200)
  }
  throw new Error(`CDP endpoint not ready: ${url} (${lastError?.message || 'timeout'})`)
}

export class CdpPage {
  constructor(wsUrl, extras = {}) {
    this.wsUrl = wsUrl
    this.ws = null
    this.nextId = 1
    this.pending = new Map()
    this.listeners = new Map()
    this.errors = []
    this.consoleErrors = []
    this.warnings = []
    this.extras = extras
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl)
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true })
      this.ws.addEventListener('error', () => reject(new Error('CDP websocket failed')), { once: true })
    })
    this.ws.addEventListener('message', (event) => {
      let message
      try { message = JSON.parse(event.data) } catch { return }
      if (message.id) {
        const pending = this.pending.get(message.id)
        if (!pending) return
        this.pending.delete(message.id)
        if (message.error) pending.reject(new Error(`${pending.method}: ${message.error.message}`))
        else pending.resolve(message.result)
        return
      }
      if (message.method) {
        if (message.method === 'Runtime.exceptionThrown') {
          const info = message.params.exceptionDetails || {}
          this.errors.push(`${info.text || 'exception'}: ${info.exception?.description || ''}`.slice(0, 1200))
        } else if (message.method === 'Runtime.consoleAPICalled') {
          const type = message.params.type
          const text = (message.params.args || []).map((arg) => arg.value ?? arg.description ?? '').join(' ')
          if (type === 'error') this.consoleErrors.push(text.slice(0, 1200))
          else if (type === 'warning') this.warnings.push(text.slice(0, 500))
        } else if (message.method === 'Log.entryAdded') {
          const entry = message.params.entry || {}
          if (entry.level === 'error') this.consoleErrors.push(`${entry.text} ${entry.url || ''}`.slice(0, 1200))
        }
        for (const handler of this.listeners.get(message.method) || []) handler(message.params)
      }
    })
    await this.send('Page.enable')
    await this.send('Runtime.enable')
    await this.send('Log.enable')
    await this.send('Network.enable')
    return this
  }

  send(method, params = {}) {
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }

  on(method, handler) {
    if (!this.listeners.has(method)) this.listeners.set(method, [])
    this.listeners.get(method).push(handler)
  }

  async setupMobile(options = {}) {
    const width = options.width || 393
    const height = options.height || 852
    const dpr = options.dpr || 2
    await this.send('Emulation.setDeviceMetricsOverride', {
      width, height, deviceScaleFactor: dpr, mobile: true, screenWidth: width, screenHeight: height,
    })
    await this.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
    await this.send('Emulation.setUserAgentOverride', {
      userAgent: options.userAgent || 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
      platform: 'Android',
    })
    await this.send('Emulation.setEmulatedMedia', { features: [] })
  }

  async setupDesktop(options = {}) {
    const width = options.width || 1440
    const height = options.height || 1000
    await this.send('Emulation.setDeviceMetricsOverride', {
      width, height, deviceScaleFactor: options.dpr || 1, mobile: false, screenWidth: width, screenHeight: height,
    })
    await this.send('Emulation.setEmulatedMedia', { features: [] })
  }

  async navigate(url, waitMs = 600) {
    const loaded = new Promise((resolve) => {
      const handler = () => resolve()
      this.on('Page.loadEventFired', handler)
    })
    await this.send('Page.navigate', { url })
    await Promise.race([loaded, sleep(10000)])
    if (waitMs) await sleep(waitMs)
  }

  async evaluate(expression, awaitPromise = true) {
    const result = await this.send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true, userGesture: true })
    if (result.exceptionDetails) {
      throw new Error(`evaluate failed: ${result.exceptionDetails.exception?.description || result.exceptionDetails.text}`)
    }
    return result.result?.value
  }

  async waitFor(expression, options = {}) {
    const timeout = options.timeout || 10000
    const interval = options.interval || 120
    const deadline = Date.now() + timeout
    let lastError
    while (Date.now() < deadline) {
      try {
        const value = await this.evaluate(`Boolean(${expression})`)
        if (value) return true
      } catch (error) { lastError = error }
      await sleep(interval)
    }
    throw new Error(`waitFor timed out: ${expression}${lastError ? ` (${lastError.message})` : ''}`)
  }

  async click(selector) {
    const ok = await this.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.click(); return true })()`)
    if (!ok) throw new Error(`click: selector not found: ${selector}`)
    await sleep(80)
  }

  async fill(selector, value) {
    const ok = await this.evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return false;
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
      setter.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`)
    if (!ok) throw new Error(`fill: selector not found: ${selector}`)
    await sleep(80)
  }

  async text(selector) {
    return this.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); return el ? (el.innerText || el.textContent || '') : '' })()`)
  }

  async screenshot(filePath, options = {}) {
    const params = { format: 'png', fromSurface: true, captureBeyondViewport: Boolean(options.fullPage) }
    if (options.fullPage) {
      const metrics = await this.send('Page.getLayoutMetrics')
      const size = metrics.cssContentSize
      params.clip = { x: 0, y: 0, width: size.width, height: size.height, scale: 1 }
    }
    const result = await this.send('Page.captureScreenshot', params)
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    fs.writeFileSync(filePath, Buffer.from(result.data, 'base64'))
    return filePath
  }
}

export async function launchEdge(options = {}) {
  const port = options.port || 9333
  const profile = options.profile || path.join(os.tmpdir(), `dsh-pocket-edge-${Date.now()}`)
  fs.mkdirSync(profile, { recursive: true })
  const child = spawn(EDGE, [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu',
    '--disable-background-networking', '--disable-component-update',
    '--disable-sync', '--disable-extensions', '--mute-audio',
    '--window-size=393,852',
    ...(options.args || []),
    'about:blank',
  ], { stdio: 'ignore', windowsHide: true })
  let exited = false
  child.on('exit', () => { exited = true })
  const targets = await pollJson(`http://127.0.0.1:${port}/json/list`, 20000)
  const pageTarget = targets.find((target) => target.type === 'page')
  if (!pageTarget) throw new Error('Edge did not expose a page target')
  const page = await new CdpPage(pageTarget.webSocketDebuggerUrl, { port, profile, child }).connect()
  page.extras.port = port
  page.extras.profile = profile
  page.extras.child = child
  page.extras.isClosed = () => exited
  return page
}

export async function closeEdge(page) {
  try { await page.send('Browser.close') } catch {}
  try { await sleep(300) } catch {}
  const child = page.extras?.child
  if (child && !page.extras.isClosed?.()) {
    try { child.kill() } catch {}
  }
}

export { sleep }
