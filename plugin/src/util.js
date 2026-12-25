import crypto from 'node:crypto'

export const APP_ID = 'dsh-pocket-bridge'
export const API_VERSION = 1

export function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url')
}

export function newId() {
  return crypto.randomUUID()
}

export function sha256(value) {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex')
}

export function safeEqual(a, b) {
  const left = Buffer.from(String(a))
  const right = Buffer.from(String(b))
  return left.length === right.length && crypto.timingSafeEqual(left, right)
}

const PAIR_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export function generatePairCode() {
  let code = ''
  for (let i = 0; i < 8; i += 1) {
    code += PAIR_ALPHABET[crypto.randomInt(0, PAIR_ALPHABET.length)]
  }
  return code
}

export function normalizePairCode(value) {
  return String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
}

export function formatPairCode(value) {
  const code = normalizePairCode(value)
  return code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code
}

export function clampString(value, max) {
  return String(value ?? '').trim().slice(0, max)
}

export function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function readJsonBody(req, limit = 256 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(Object.assign(new Error('request body too large'), { code: 'BODY_TOO_LARGE', status: 413 }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (size === 0) {
        resolve({})
        return
      }
      try {
        const value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        if (!isPlainObject(value)) {
          reject(Object.assign(new Error('request body must be a JSON object'), { code: 'BAD_JSON', status: 400 }))
          return
        }
        resolve(value)
      } catch {
        reject(Object.assign(new Error('request body is not valid JSON'), { code: 'BAD_JSON', status: 400 }))
      }
    })
    req.on('error', reject)
  })
}

export function errorText(error) {
  if (!error) return 'unknown error'
  if (typeof error === 'string') return error
  return error.message || String(error)
}

export function errorCode(error) {
  return error && typeof error === 'object' && typeof error.code === 'string' ? error.code : undefined
}
