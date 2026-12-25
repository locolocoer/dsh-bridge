(function () {
  'use strict'

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, function (char) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]
    })
  }

  function escapeAttr(value) {
    return escapeHtml(value).replace(/\n/g, ' ')
  }

  function safeUrl(value) {
    const url = String(value || '').trim()
    return /^https?:\/\//i.test(url) ? url : ''
  }

  function renderInline(raw) {
    const tokens = []
    const stash = function (html) {
      tokens.push(html)
      return '\u0000' + (tokens.length - 1) + '\u0000'
    }

    let text = String(raw ?? '')
    text = text.replace(/`([^`\n]+)`/g, function (_match, code) {
      return stash('<code>' + escapeHtml(code) + '</code>')
    })
    // Local file links are common in DSH answers: [label](<C:/path/file.md#L3-L8>).
    // Render their label cleanly (never as an external link); the message file
    // tray below the bubble provides the authenticated, scoped open action.
    text = text.replace(/!?\[([^\]\n]{1,300})\]\((?:<([^>\n]{1,1000})>|([^)\n]{1,1000}))\)/g, function (match, label, angled, plain) {
      let dest = String(angled !== undefined ? angled : plain || '').trim()
      const title = /\s+["'][^"']*["']\s*$/.exec(dest)
      if (title) dest = dest.slice(0, title.index).trim()
      if (!dest) return match
      if (/^https?:\/\//i.test(dest)) {
        return stash('<a href="' + escapeAttr(dest) + '" rel="noopener noreferrer">' + escapeHtml(label) + '</a>')
      }
      if (/^(?:mailto:|tel:|data:|javascript:|\/\/)/i.test(dest)) return match
      return stash('<span class="md-local-ref">' + escapeHtml(label) + '</span>')
    })
    text = text.replace(/<((?:file:\/\/\/|[A-Za-z]:[\\/]|\.{0,2}\/)[^>\n]{1,1000})>/g, function (_match, local) {
      return stash('<span class="md-local-ref">' + escapeHtml(local.trim()) + '</span>')
    })
    text = text.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, function (_match, label, url) {
      const href = safeUrl(url)
      return href ? stash('<a href="' + escapeAttr(href) + '" rel="noopener noreferrer">' + escapeHtml(label) + '</a>') : _match
    })
    text = escapeHtml(text)
    text = text.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    text = text.replace(/__([^_\n]+)__/g, '<strong>$1</strong>')
    text = text.replace(/~~([^~\n]+)~~/g, '<del>$1</del>')
    text = text.replace(/(^|[\s(（])\*([^*\n]+)\*(?=$|[\s).,;:!?，。；：！？）])/g, '$1<em>$2</em>')
    text = text.replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)）\]])/g, function (url) {
      return '<a href="' + url + '" rel="noopener noreferrer">' + url + '</a>'
    })
    return text.replace(/\u0000(\d+)\u0000/g, function (_match, index) {
      return tokens[Number(index)] || ''
    })
  }

  const BLOCK_START = /^(?:```|#{1,4}\s+|>\s?|\s*[-*+]\s+|\s*\d+[.)]\s+|([-*_])\1{2,}\s*$)/

  function render(raw) {
    const source = String(raw ?? '').replace(/\r\n?/g, '\n')
    const lines = source.split('\n')
    const out = []
    let i = 0

    while (i < lines.length) {
      const line = lines[i]
      const trimmed = line.trim()

      if (!trimmed) {
        i += 1
        continue
      }

      if (trimmed.startsWith('```')) {
        const language = trimmed.slice(3).trim().split(/\s+/)[0] || ''
        let code = []
        i += 1
        while (i < lines.length && !lines[i].trim().startsWith('```')) {
          code.push(lines[i])
          i += 1
        }
        if (i < lines.length) i += 1
        out.push(
          '<div class="code-block"><div class="code-head"><span>' + escapeHtml(language.slice(0, 24) || '代码') +
          '</span><button type="button" class="copy-code" data-copy-code>复制</button></div>' +
          '<pre><code>' + escapeHtml(code.join('\n')) + '</code></pre></div>'
        )
        continue
      }

      const heading = /^(#{1,4})\s+(.+)$/.exec(trimmed)
      if (heading) {
        const level = Math.min(5, heading[1].length + 1)
        out.push('<h' + level + '>' + renderInline(heading[2]) + '</h' + level + '>')
        i += 1
        continue
      }

      if (/^([-*_])\1{2,}\s*$/.test(trimmed)) {
        out.push('<hr>')
        i += 1
        continue
      }

      if (/^>\s?/.test(line)) {
        const quote = []
        while (i < lines.length && /^>\s?/.test(lines[i])) {
          quote.push(lines[i].replace(/^>\s?/, ''))
          i += 1
        }
        out.push('<blockquote>' + quote.map(renderInline).join('<br>') + '</blockquote>')
        continue
      }

      if (/^\s*[-*+]\s+/.test(line)) {
        const items = []
        while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
          let item = lines[i].replace(/^\s*[-*+]\s+/, '')
          i += 1
          while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*[-*+]\s+/.test(lines[i])) {
            item += ' ' + lines[i].trim()
            i += 1
          }
          items.push(item)
        }
        out.push('<ul>' + items.map(function (item) { return '<li>' + renderInline(item) + '</li>' }).join('') + '</ul>')
        continue
      }

      if (/^\s*\d+[.)]\s+/.test(line)) {
        const items = []
        while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
          let item = lines[i].replace(/^\s*\d+[.)]\s+/, '')
          i += 1
          while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*\d+[.)]\s+/.test(lines[i])) {
            item += ' ' + lines[i].trim()
            i += 1
          }
          items.push(item)
        }
        out.push('<ol>' + items.map(function (item) { return '<li>' + renderInline(item) + '</li>' }).join('') + '</ol>')
        continue
      }

      const paragraph = []
      while (i < lines.length && lines[i].trim() && !BLOCK_START.test(lines[i])) {
        paragraph.push(lines[i])
        i += 1
      }
      if (!paragraph.length) {
        paragraph.push(lines[i])
        i += 1
      }
      out.push('<p>' + paragraph.map(renderInline).join('<br>') + '</p>')
    }

    return out.join('')
  }

  window.DSHPocketMarkdown = { render: render, escapeHtml: escapeHtml }
})()
