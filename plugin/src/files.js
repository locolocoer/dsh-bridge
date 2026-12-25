import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const MAX_FILE_BYTES = 256 * 1024 * 1024
const MAX_REFS_PER_MESSAGE = 12
const MAX_REFS_PAGE = 80

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.heic', '.heif', '.svg', '.ico'])
const MARKDOWN_EXTS = new Set(['.md', '.markdown', '.mdown', '.mkd'])
const TEXT_EXTS = new Set([
  '.txt', '.text', '.log', '.csv', '.tsv', '.json', '.jsonl', '.ndjson', '.yaml', '.yml', '.toml', '.ini', '.conf', '.cfg', '.env',
  '.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.py', '.rb', '.php', '.java', '.kt', '.kts', '.swift', '.m', '.mm', '.c', '.h',
  '.cc', '.cpp', '.hpp', '.cs', '.go', '.rs', '.sh', '.bash', '.zsh', '.fish', '.ps1', '.bat', '.cmd', '.html', '.htm', '.css',
  '.scss', '.less', '.xml', '.plist', '.sql', '.graphql', '.gql', '.vue', '.svelte', '.dockerfile', '.gitignore', '.gitattributes',
])
const AUDIO_EXTS = new Set(['.mp3', '.m4a', '.wav', '.ogg', '.oga', '.flac', '.aac', '.opus'])
const VIDEO_EXTS = new Set(['.mp4', '.m4v', '.mov', '.webm', '.ogv', '.mkv'])
const ARCHIVE_EXTS = new Set(['.zip', '.tar', '.gz', '.tgz', '.7z', '.rar', '.bz2', '.xz'])

const MIME_BY_EXT = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.heic': 'image/heic', '.heif': 'image/heif',
  '.pdf': 'application/pdf', '.md': 'text/markdown; charset=utf-8', '.markdown': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.text': 'text/plain; charset=utf-8', '.log': 'text/plain; charset=utf-8', '.csv': 'text/csv; charset=utf-8', '.tsv': 'text/tab-separated-values; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.jsonl': 'application/x-ndjson; charset=utf-8', '.ndjson': 'application/x-ndjson; charset=utf-8',
  '.yaml': 'text/yaml; charset=utf-8', '.yml': 'text/yaml; charset=utf-8', '.toml': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8',
  '.js': 'text/plain; charset=utf-8', '.mjs': 'text/plain; charset=utf-8', '.cjs': 'text/plain; charset=utf-8', '.jsx': 'text/plain; charset=utf-8',
  '.ts': 'text/plain; charset=utf-8', '.tsx': 'text/plain; charset=utf-8', '.py': 'text/plain; charset=utf-8', '.rb': 'text/plain; charset=utf-8',
  '.php': 'text/plain; charset=utf-8', '.java': 'text/plain; charset=utf-8', '.kt': 'text/plain; charset=utf-8', '.swift': 'text/plain; charset=utf-8',
  '.c': 'text/plain; charset=utf-8', '.h': 'text/plain; charset=utf-8', '.cc': 'text/plain; charset=utf-8', '.cpp': 'text/plain; charset=utf-8',
  '.hpp': 'text/plain; charset=utf-8', '.cs': 'text/plain; charset=utf-8', '.go': 'text/plain; charset=utf-8', '.rs': 'text/plain; charset=utf-8',
  '.sh': 'text/plain; charset=utf-8', '.bash': 'text/plain; charset=utf-8', '.zsh': 'text/plain; charset=utf-8', '.ps1': 'text/plain; charset=utf-8',
  '.bat': 'text/plain; charset=utf-8', '.cmd': 'text/plain; charset=utf-8', '.html': 'text/plain; charset=utf-8', '.htm': 'text/plain; charset=utf-8',
  '.css': 'text/plain; charset=utf-8', '.scss': 'text/plain; charset=utf-8', '.less': 'text/plain; charset=utf-8', '.sql': 'text/plain; charset=utf-8',
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.flac': 'audio/flac', '.aac': 'audio/aac', '.opus': 'audio/opus',
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.ogv': 'video/ogg', '.mkv': 'video/x-matroska',
  '.zip': 'application/zip', '.tar': 'application/x-tar', '.gz': 'application/gzip', '.tgz': 'application/gzip', '.7z': 'application/x-7z-compressed', '.rar': 'application/vnd.rar',
  '.apk': 'application/vnd.android.package-archive', '.ipa': 'application/octet-stream',
}

export function fileKind(filePath) {
  const ext = path.extname(String(filePath || '')).toLowerCase()
  if (IMAGE_EXTS.has(ext)) return 'image'
  if (ext === '.pdf') return 'pdf'
  if (MARKDOWN_EXTS.has(ext)) return 'markdown'
  if (TEXT_EXTS.has(ext)) return 'text'
  if (AUDIO_EXTS.has(ext)) return 'audio'
  if (VIDEO_EXTS.has(ext)) return 'video'
  if (ext === '.apk') return 'apk'
  if (ext === '.ipa') return 'ipa'
  if (ARCHIVE_EXTS.has(ext)) return 'archive'
  if (ext === '.exe' || ext === '.msi' || ext === '.dmg' || ext === '.pkg' || ext === '.deb' || ext === '.rpm' || ext === '.appimage') return 'installer'
  return 'other'
}

export function mimeTypeForFile(filePath) {
  const ext = path.extname(String(filePath || '')).toLowerCase()
  return MIME_BY_EXT[ext] || 'application/octet-stream'
}

function canonicalFilePath(filePath) {
  try {
    return typeof fs.realpathSync.native === 'function' ? fs.realpathSync.native(filePath) : fs.realpathSync(filePath)
  } catch {
    return filePath
  }
}

function fileKey(filePath) {
  return process.platform === 'win32' ? canonicalFilePath(filePath).toLowerCase() : canonicalFilePath(filePath)
}

function trimCandidate(value) {
  let text = String(value || '').trim()
  if (text.startsWith('<') && text.endsWith('>')) text = text.slice(1, -1).trim()
  return text.replace(/[.,;:!?，。；：！？、）)】\]]+$/u, '').trim()
}

function lineRangeFromAnchor(anchor) {
  const match = /^L(\d+)(?:-L?(\d+))?$/i.exec(String(anchor || ''))
  if (!match) return null
  const start = Number(match[1])
  const end = match[2] ? Number(match[2]) : start
  if (!Number.isSafeInteger(start) || start < 1 || !Number.isSafeInteger(end) || end < start) return null
  return { start, end: Math.min(end, start + 2000) }
}

function probeFile(rawValue, cwd) {
  let value = trimCandidate(rawValue)
  if (!value || value.length > 4096) return null
  if (/^file:\/\//i.test(value)) {
    try {
      value = fileURLToPath(value)
    } catch {
      return null
    }
  } else if (/^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(value) || /^(?:mailto|tel|data|javascript):/i.test(value)) {
    return null
  }
  if (value === '~' || value.startsWith('~/') || value.startsWith('~\\')) value = path.join(os.homedir(), value.slice(1))
  let resolved = path.isAbsolute(value) ? path.normalize(value) : (cwd ? path.resolve(cwd, value) : '')
  if (!resolved) return null
  let stat
  try {
    stat = fs.statSync(resolved)
  } catch {
    return null
  }
  if (!stat.isFile() || stat.size > MAX_FILE_BYTES) return null
  const canonical = canonicalFilePath(resolved)
  return {
    path: canonical,
    name: path.basename(canonical),
    size: stat.size,
    mtimeMs: Math.round(stat.mtimeMs),
    kind: fileKind(canonical),
  }
}

function resolveCandidate(rawValue, cwd) {
  const direct = probeFile(rawValue, cwd)
  if (direct) return { ...direct, lineStart: null, lineEnd: null }
  const value = String(rawValue || '').trim()
  const hash = value.lastIndexOf('#')
  if (hash <= 0) return null
  const base = probeFile(value.slice(0, hash), cwd)
  if (!base) return null
  const range = lineRangeFromAnchor(value.slice(hash + 1))
  return { ...base, lineStart: range?.start ?? null, lineEnd: range?.end ?? null }
}

function pathLike(value) {
  const text = value.trim()
  if (!text || text.length > 500) return false
  if (/^(?:https?:|mailto:|tel:|data:|javascript:)/i.test(text)) return false
  return /^(?:file:\/\/|~|[A-Za-z]:[\\/]|\/|\\\\)/i.test(text) || /[\\/]/.test(text) || /\.[A-Za-z0-9]{1,10}$/.test(text)
}

/**
 * Collect existing local files referenced by a page of normalized messages.
 * Handles Markdown links (including angle-bracket destinations and #L.. line
 * anchors), inline-code file names, and absolute/relative path-like strings.
 * Every returned file is real, readable in principle, and inside a capped size.
 */
export function scanFileReferences(messages, cwd = '') {
  let pageCount = 0
  for (const message of messages || []) {
    if (!message || typeof message !== 'object') continue
    if (!message.fileRefs) message.fileRefs = []
    if (typeof message.text !== 'string' || !message.text) continue
    const refs = []
    const seen = new Set()
    const add = (rawValue, label) => {
      if (refs.length >= MAX_REFS_PER_MESSAGE || pageCount >= MAX_REFS_PAGE) return
      const resolved = resolveCandidate(rawValue, cwd)
      if (!resolved) return
      const key = fileKey(resolved.path)
      if (seen.has(key)) return
      seen.add(key)
      refs.push({
        raw: String(rawValue).slice(0, 500),
        label: String(label || '').replace(/\s+/g, ' ').trim().slice(0, 160) || resolved.name,
        path: resolved.path,
        name: resolved.name,
        size: resolved.size,
        mtimeMs: resolved.mtimeMs,
        kind: resolved.kind,
        lineStart: resolved.lineStart,
        lineEnd: resolved.lineEnd,
      })
      pageCount += 1
    }

    let work = message.text.replace(/\r\n?/g, '\n')
    // Local Markdown links: [label](<C:/path with spaces/file.md#L1-L3>) or [label](relative/file.md).
    work = work.replace(/\[([^\]\n]{1,300})\]\((?:<([^>\n]{1,1000})>|([^)\n]{1,1000}))\)/g, (match, label, angled, plain) => {
      let destination = (angled !== undefined ? angled : plain || '').trim()
      if (!destination) return ' '
      const title = /\s+["'][^"']*["']\s*$/.exec(destination)
      if (title) destination = destination.slice(0, title.index).trim()
      if (!/^(?:https?:|mailto:|tel:|data:|javascript:|\/\/)/i.test(destination) && !destination.startsWith('#')) add(destination, label)
      return ' '
    })
    // Inline code paths, including relative names and paths containing spaces.
    work = work.replace(/`([^`\n]{1,500})`/g, (match, content) => {
      const value = content.trim()
      if (pathLike(value)) add(value, '')
      return ' '
    })
    // Raw Windows / UNC absolute paths.
    work = work.replace(/(?:[A-Za-z]:[\\/]|\\\\)[^\s`"'<>|）)】\]]+/g, (match) => {
      add(match, '')
      return ' '
    })
    // Raw POSIX absolute paths (never scheme URLs).
    work = work.replace(/(^|[\s(（「【])((?:\/(?!\/))[^\s`"'<>）)】\]]+)/g, (match, prefix, candidate) => {
      add(candidate, '')
      return `${prefix} `
    })
    // Relative paths that contain a separator, e.g. docs/guide.md or .dsh/foo.
    work = work.replace(/(^|[\s(（「【])([A-Za-z0-9_.$@~+(][^\s`"'<>|）)】\]]*[\\/][^\s`"'<>|）)】\]]+)/g, (match, prefix, candidate) => {
      if (!/^(?:https?:|mailto:|tel:|data:|javascript:)/i.test(candidate)) add(candidate, '')
      return `${prefix} `
    })
    message.fileRefs = refs
  }
  return messages
}
